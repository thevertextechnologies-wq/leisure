/** What a store sells, and every change of its stock. */
import { z } from "zod";
import { MONEY, paymentMethods, stockKinds, type StockKind } from "../../shared/config.js";
import type { Session } from "../auth/session.js";
import { db, type Tx } from "../db.js";
import { ApiError, isUniqueViolation } from "../errors.js";
import { removeImage } from "../storage.js";
import { audit } from "./audit.js";
import { addDays, todayIn, zonedTime } from "./dates.js";

const MAX_PIECES = 1_000_000;
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();
const price = z.number("Enter a price").min(0, "Enter a price").max(1_000_000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals");
const pieces = z.number("Enter the quantity").int("Use a whole number").min(0, "Enter the quantity").max(MAX_PIECES);

export const productInput = z.object({
  name: z.string().trim().min(2, "Enter the product's name").max(120),
  type: z.string().trim().min(2, "Enter the type").max(60),
  sku: z.string().trim().min(1, "Enter the SKU").max(60).transform((v) => v.toUpperCase()),
  size: optionalText(30),
  color: optionalText(40),
  price,
  lowAt: pieces.default(3),
  notes: optionalText(1000),
  isActive: z.boolean().default(true),
});
/** The quantity is only typed when a product is new. Afterwards every change is a stock movement. */
export const newProductInput = productInput.extend({ quantity: pieces.default(0) });

export const stockInput = z.object({
  kind: z.enum(Object.keys(stockKinds) as [StockKind, ...StockKind[]]),
  /** Pieces. For COUNTED: how many there are now. */
  quantity: pieces,
  /** Per piece, for a sale or a refund. The product's price if left out. */
  price: price.optional(),
  method: z.enum(Object.keys(paymentMethods) as [keyof typeof paymentMethods, ...(keyof typeof paymentMethods)[]]).optional(),
  note: optionalText(200),
});

const minorUnits = (amount: number) => Math.round(amount * 100);
const skuTaken = (error: unknown): never => {
  if (isUniqueViolation(error)) throw new ApiError(409, "Another product already has this SKU");
  throw error;
};
const shown = { id: true, name: true, type: true, sku: true, size: true, color: true, price: true, quantity: true, lowAt: true, notes: true, photoUrl: true, isActive: true } as const;

export const listProducts = (session: Session) =>
  db.product.findMany({ where: { companyId: session.companyId }, select: shown, orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] });

export async function createProduct(session: Session, { quantity, ...input }: z.infer<typeof newProductInput>) {
  return db
    .$transaction(async (tx) => {
      const product = await tx.product.create({ data: { ...input, price: minorUnits(input.price), quantity, companyId: session.companyId } });
      if (quantity) await tx.stockMovement.create({ data: { companyId: session.companyId, productId: product.id, kind: "RECEIVED", change: quantity, byName: session.name } });
      await audit(tx, session, "product.create", product.id, `${product.name} (${product.sku}), ${quantity}`);
      return { id: product.id };
    })
    .catch(skuTaken);
}

export async function updateProduct(session: Session, id: string, input: z.infer<typeof productInput>) {
  await db
    .$transaction(async (tx) => {
      const { count } = await tx.product.updateMany({ where: { id, companyId: session.companyId }, data: { ...input, price: minorUnits(input.price) } });
      if (!count) throw new ApiError(404, "Product not found");
      await audit(tx, session, "product.update", id, `${input.name} (${input.sku})`);
    })
    .catch(skuTaken);
}

/** Waits for anyone else who is changing this product, so two sales at once can't sell the same piece. */
async function lockProduct(tx: Tx, session: Session, id: string) {
  await tx.$queryRaw`SELECT 1 FROM "Product" WHERE "id" = ${id} AND "companyId" = ${session.companyId} FOR UPDATE`;
  const product = await tx.product.findFirst({ where: { id, companyId: session.companyId } });
  if (!product) throw new ApiError(404, "Product not found");
  return product;
}

export async function deleteProduct(session: Session, id: string) {
  const photo = await db.$transaction(async (tx) => {
    const product = await lockProduct(tx, session, id);
    if (await tx.stockMovement.count({ where: { productId: id, kind: { in: ["SOLD", "RETURNED"] } } })) throw new ApiError(409, "This product has sales, so it can't be deleted. Hide it instead.");
    await tx.product.delete({ where: { id } });
    await audit(tx, session, "product.delete", id, `${product.name} (${product.sku})`);
    return product.photoPublicId;
  });
  await removeImage(photo);
}

export async function recordStock(session: Session, id: string, input: z.infer<typeof stockInput>) {
  const { kind, quantity } = input;
  if (kind !== "COUNTED" && !quantity) throw new ApiError(400, "Enter the quantity");
  return db.$transaction(async (tx) => {
    const product = await lockProduct(tx, session, id);
    const change = kind === "COUNTED" ? quantity - product.quantity : kind === "SOLD" || kind === "DAMAGED" ? -quantity : quantity;
    const left = product.quantity + change;
    if (left < 0) throw new ApiError(409, `Only ${product.quantity} left in stock`);
    if (left > MAX_PIECES) throw new ApiError(400, "This quantity is too large");
    const isMoney = kind === "SOLD" || kind === "RETURNED";
    const amount = isMoney ? quantity * (input.price === undefined ? product.price : minorUnits(input.price)) : 0;
    if (amount > 2_000_000_000) throw new ApiError(400, "This amount is too large");
    if (!change) return { quantity: left };
    await tx.product.update({ where: { id }, data: { quantity: left } });
    await tx.stockMovement.create({
      data: { companyId: session.companyId, productId: id, kind, change, amount: kind === "RETURNED" ? -amount : amount, method: isMoney ? (input.method ?? "CASH") : null, note: input.note, byName: session.name },
    });
    await audit(tx, session, `stock.${kind.toLowerCase()}`, id, `${product.name} (${product.sku}), ${change > 0 ? "+" : ""}${change}`);
    return { quantity: left };
  });
}

/** The latest changes, of everything or of one product. */
export async function listStock(session: Session, productId: string | null) {
  const rows = await db.stockMovement.findMany({
    where: { companyId: session.companyId, ...(productId ? { productId } : {}) },
    select: { id: true, kind: true, change: true, amount: true, method: true, note: true, byName: true, createdAt: true, product: { select: { id: true, name: true, sku: true, size: true, color: true, photoUrl: true } } },
    orderBy: { createdAt: "desc" }, take: 200,
  });
  return rows.map(({ createdAt, ...row }) => ({ ...row, at: createdAt }));
}

const isLow = (p: { quantity: number; lowAt: number }) => p.quantity <= p.lowAt;

/** The store's part of the Command Centre. Sales only for those who may see money. */
export async function getStore(session: Session) {
  const { companyId, timezone } = session;
  const today = todayIn(timezone);
  const products = await db.product.findMany({ where: { companyId, isActive: true }, select: { id: true, name: true, sku: true, size: true, type: true, price: true, quantity: true, lowAt: true } });
  const types = new Map<string, number>();
  for (const p of products) if (p.quantity) types.set(p.type, (types.get(p.type) ?? 0) + p.quantity);
  const low = products.filter(isLow).sort((a, b) => a.quantity - b.quantity);
  const stock = {
    products: products.length,
    units: products.reduce((n, p) => n + p.quantity, 0),
    value: products.reduce((n, p) => n + p.quantity * p.price, 0),
    out: products.filter((p) => !p.quantity).length,
    low: low.filter((p) => p.quantity).length,
    running: low.slice(0, 8).map(({ id, name, sku, size, quantity }) => ({ id, name, sku, size, quantity })),
    types: [...types].map(([type, units]) => ({ type, units })).sort((a, b) => b.units - a.units),
  };
  if (!MONEY.includes(session.role)) return { ...stock, value: null, sales: null };

  const month = today.slice(0, 7);
  const months = Array.from({ length: 6 }, (_, i) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 6 + i, 1)).toISOString().slice(0, 7));
  const from = zonedTime(`${months[0]}-01`, "00:00", timezone);
  const rows = await db.$queryRaw<{ day: string; method: keyof typeof paymentMethods; amount: bigint; units: bigint }[]>`
    SELECT to_char("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS "day", "method"::text AS "method", SUM("amount") AS "amount", -SUM("change") AS "units"
    FROM "StockMovement" WHERE "companyId" = ${companyId} AND "kind" IN ('SOLD', 'RETURNED') AND "createdAt" >= ${from} GROUP BY 1, 2`;
  const total = (test: (row: { day: string; method: string }) => boolean) =>
    rows.filter(test).reduce((sum, r) => ({ amount: sum.amount + Number(r.amount), units: sum.units + Number(r.units) }), { amount: 0, units: 0 });
  const best = await db.stockMovement.groupBy({
    by: ["productId"], where: { companyId, kind: { in: ["SOLD", "RETURNED"] }, createdAt: { gte: zonedTime(addDays(today, -29), "00:00", timezone) } },
    _sum: { change: true, amount: true }, orderBy: { _sum: { change: "asc" } }, take: 6,
  });
  const names = await db.product.findMany({ where: { companyId, id: { in: best.map((b) => b.productId) } }, select: { id: true, name: true, sku: true, size: true } });
  return {
    ...stock,
    sales: {
      today: total((r) => r.day === today),
      month: total((r) => r.day.startsWith(month)),
      days: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ day, ...total((r) => r.day === day) })),
      months: months.map((m) => ({ month: m, ...total((r) => r.day.startsWith(m)) })),
      methods: (Object.keys(paymentMethods) as (keyof typeof paymentMethods)[]).map((method) => ({ method, amount: total((r) => r.method === method && r.day.startsWith(month)).amount })),
      best: best.map((b) => ({ ...names.find((n) => n.id === b.productId)!, units: -(b._sum.change ?? 0), amount: b._sum.amount ?? 0 })).filter((b) => b.units > 0),
    },
  };
}
