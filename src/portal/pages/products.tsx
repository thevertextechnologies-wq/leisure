import { useState, type ReactNode } from "react";
import { AlertTriangle, Boxes, History, Minus, Package, PackageX, Plus, Shirt, ShoppingCart } from "lucide-react";
import { DESK, MANAGERS, MONEY, paymentMethods, productTypes, stockKinds, type StockKind } from "../../../shared/config";
import { api, LIVE, useApi, usePolling } from "../api";
import { typeKey, typeName } from "../business";
import { t } from "../i18n";
import { ImageUpload } from "../components/uploads";
import { Badge, Button, Card, Checkbox, cn, ConfirmModal, dateTime, Empty, Field, Form, IconBox, Input, Loading, minor, Modal, PageHeader, Segmented, Select, Textarea, TextButton, thumbnail, type Tone, toneClass } from "../components/ui";
import type { Me } from "../types";

type Product = { id: string; name: string; type: string; sku: string; size: string | null; color: string | null; price: number; quantity: number; lowAt: number; notes: string | null; photoUrl: string | null; isActive: boolean };
type Movement = { id: string; kind: StockKind; change: number; amount: number; method: keyof typeof paymentMethods | null; note: string | null; byName: string; at: string; product: Pick<Product, "id" | "name" | "sku" | "size" | "color" | "photoUrl"> };

const isLow = (p: Product) => p.quantity > 0 && p.quantity <= p.lowAt;
const pieces = (n: number) => t(n === 1 ? "{n} piece" : "{n} pieces", { n: n.toLocaleString("en-US") });
const about = (p: { sku: string; size: string | null; color: string | null }) => <><bdi>{p.sku}</bdi>{[p.size, p.color].filter(Boolean).map((v) => `, ${v}`)}</>;

const Picture = ({ url }: { url: string | null }) => url
  ? <img src={thumbnail(url)} alt="" loading="lazy" className="size-12 shrink-0 rounded-xl bg-canvas object-cover" />
  : <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold-soft to-brand-soft text-brand-dark"><Shirt size={20} /></span>;

const Fact = ({ label, icon, tone, children }: { label: string; icon: ReactNode; tone: Tone; children: ReactNode }) => (
  <div className={cn("tone-tile rounded-3xl p-4", toneClass[tone])}>
    <div className="flex items-center justify-between gap-2"><span className="text-sm text-ink/75">{label}</span><IconBox filled tone={tone}>{icon}</IconBox></div>
    <p className="mt-2 text-xl font-bold tabular-nums tracking-tight sm:text-2xl">{children}</p>
  </div>
);

const filters = { ALL: t("For sale"), LOW: t("Running low"), OUT: t("Out of stock"), HIDDEN: t("Hidden") } as const;
type Filter = keyof typeof filters;
const matches = (p: Product, filter: Filter) => (filter === "HIDDEN" ? !p.isActive : p.isActive && (filter === "ALL" || (filter === "OUT" ? !p.quantity : isLow(p))));

export function ProductsPage({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Product[]>("/products");
  usePolling(reload, LIVE);
  const [view, setView] = useState<"products" | "history">("products");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [type, setType] = useState("");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [stock, setStock] = useState<{ product: Product; kind: StockKind } | null>(null);
  const [adding, setAdding] = useState(0);
  const canEdit = DESK.includes(me.user.role);
  const { currency } = me.user;
  const q = search.trim().toLowerCase();
  const all = data ?? [];
  const forSale = all.filter((p) => p.isActive);
  const types = [...new Set(all.map((p) => p.type))].sort((a, b) => typeName(a).localeCompare(typeName(b)));
  const rows = all.filter((p) => matches(p, filter) && (!type || p.type === type) && (!q || [p.name, p.sku, p.type, typeName(p.type), p.color, p.size].some((v) => v?.toLowerCase().includes(q))));
  return (
    <>
      <PageHeader title={t("Products")} subtitle={t("What you sell, and how many pieces are left")} action={<>
        <Input aria-label={t("Search products")} type="search" placeholder={t("Search name, SKU or type")} value={search} onChange={(e) => { setSearch(e.target.value); setView("products"); }} className="mt-0! w-full sm:w-72!" />
        {canEdit && <Button data-tour="add-product" variant="primary" onClick={() => { setAdding(adding + 1); setEditing("new"); }}><Plus size={16} /> {t("Add product")}</Button>}
      </>} />
      {MONEY.includes(me.user.role) && <div className="mb-5"><Segmented label={t("Products")} value={view} onChange={setView} options={[["products", t("Products")], ["history", t("Sales and stock history")]]} /></div>}
      {view === "history" ? <HistoryCard me={me} /> : !data ? <Loading error={error} /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <Fact label={t("Products for sale")} icon={<Shirt size={17} />} tone="blue">{forSale.length.toLocaleString("en-US")}</Fact>
            <Fact label={t("Pieces in stock")} icon={<Boxes size={17} />} tone="green">{forSale.reduce((n, p) => n + p.quantity, 0).toLocaleString("en-US")}</Fact>
            <Fact label={t("Running low")} icon={<AlertTriangle size={17} />} tone="gold">{forSale.filter(isLow).length}</Fact>
            <Fact label={t("Out of stock")} icon={<PackageX size={17} />} tone="red">{forSale.filter((p) => !p.quantity).length}</Fact>
          </div>
          <Card title={t("Products")} icon={<Package size={16} />} tone="dark">
            {all.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-3">
                <Select aria-label={t("Filter products")} value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="mt-0! w-auto!">{Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select>
                <Select aria-label={t("Type")} value={type} onChange={(e) => setType(e.target.value)} className="mt-0! w-auto! max-w-full"><option value="">{t("All types")}</option>{types.map((x) => <option key={x} value={x}>{typeName(x)}</option>)}</Select>
              </div>
            )}
            {!rows.length ? <Empty>{all.length ? t("No products match.") : t("No products yet. Add the first one with its type, SKU and quantity.")}</Empty> : (
              <ul className="divide-y divide-line">
                {rows.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-3 text-sm">
                    <span className="flex min-w-0 flex-1 basis-1/2 items-center gap-3 sm:basis-60">
                      <Picture url={p.photoUrl} />
                      <span className="min-w-0"><span className="block break-words font-semibold">{p.name}</span><span className="block break-words text-muted">{typeName(p.type)}, {about(p)}</span></span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1 sm:contents">
                      <span className="font-semibold tabular-nums sm:w-28">{minor(p.price, currency)}</span>
                      <span className="max-sm:text-end sm:w-32">{!p.isActive ? <Badge>{t("Hidden")}</Badge> : <Badge tone={!p.quantity ? "red" : isLow(p) ? "gold" : "green"}>{p.quantity ? pieces(p.quantity) : t("Out of stock")}</Badge>}{!p.isActive && <span className="ms-2 text-muted">{pieces(p.quantity)}</span>}</span>
                    </span>
                    {canEdit && (
                      <span className="flex flex-wrap gap-2 max-sm:w-full max-sm:*:grow">
                        <Button variant="dark" disabled={!p.quantity} aria-label={t("Sell {name}", { name: p.name })} onClick={() => setStock({ product: p, kind: "SOLD" })}><ShoppingCart size={15} /> {t("Sell")}</Button>
                        <Button aria-label={t("Change the stock of {name}", { name: p.name })} onClick={() => setStock({ product: p, kind: "RECEIVED" })}>{t("Stock")}</Button>
                        <Button aria-label={t("Edit {name}", { name: p.name })} onClick={() => setEditing(p)}>{t("Edit")}</Button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
      {editing && <ProductModal key={editing === "new" ? adding : editing.id} me={me} product={editing === "new" ? null : editing} types={types} onChanged={reload} onAnother={() => setAdding(adding + 1)} onClose={() => { setEditing(null); reload(); }} />}
      {stock && <StockModal {...stock} currency={currency} onClose={() => setStock(null)} onSaved={() => { setStock(null); reload(); }} />}
    </>
  );
}

function ProductModal({ me, product, types, onChanged, onAnother, onClose }: { me: Me; product: Product | null; types: string[]; onChanged: () => void; onAnother: () => void; onClose: () => void }) {
  const [deleting, setDeleting] = useState(false);
  /** A new product is saved first; its picture follows. */
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  const { data, reload } = useApi<Product[]>("/products");
  const shown = added ?? product;
  const photo = shown && me.uploads && <ImageUpload label="photo" thing name={shown.name} url={data?.find((p) => p.id === shown.id)?.photoUrl ?? null} path={`/products/${shown.id}/photo`} onChanged={() => { reload(); onChanged(); }} />;
  if (added) return (
    <Modal title={t("{name} is added", { name: added.name })} onClose={onClose}>
      {photo && <><p className="mb-4 text-sm text-muted">{t("Add a picture, so everyone recognizes it. You can also do this later.")}</p>{photo}</>}
      <div className="mt-6 flex flex-wrap justify-end gap-2"><Button onClick={onAnother}><Plus size={16} /> {t("Add another product")}</Button><Button variant="primary" onClick={onClose}>{t("Done")}</Button></div>
    </Modal>
  );
  if (deleting && product) return (
    <ConfirmModal title={t("Delete product")} done={t("Product deleted")} confirmLabel={t("Delete")} message={t("Delete “{name}” with its stock history?", { name: product.name })} onClose={() => setDeleting(false)}
      onConfirm={async () => { await api("DELETE", `/products/${product.id}`); onClose(); }} />
  );
  const suggestions = [...new Set([...types.map(typeName), ...productTypes.map((x) => t(x))])];
  return (
    <Modal title={product ? t("Edit product") : t("Add product")} onClose={onClose}>
      {product && photo && <div className="mb-5">{photo}</div>}
      <Form submitLabel={t("Save")} done={product ? t("Saved") : t("Product added")} footer={<>{product && MANAGERS.includes(me.user.role) && <Button variant="danger" className="me-auto" onClick={() => setDeleting(true)}>{t("Delete")}</Button>}<Button onClick={onClose}>{t("Cancel")}</Button></>} onSubmit={async (v) => {
        const body = { ...v, type: typeKey(v.type), price: Number(v.price), lowAt: Number(v.lowAt), isActive: product ? v.isActive === "on" : true };
        if (product) { await api("PUT", `/products/${product.id}`, body); onClose(); return; }
        const { id } = await api<{ id: string }>("POST", "/products", { ...body, quantity: Number(v.quantity) });
        onChanged();
        setAdded({ id, name: v.name.trim() });
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Product name")} className="sm:col-span-2"><Input name="name" remember="product" required minLength={2} maxLength={120} autoFocus={!product} defaultValue={product?.name} /></Field>
          <Field label={t("Type")} hint={t("Choose one or type your own.")}><Input name="type" choices={suggestions} required minLength={2} maxLength={60} defaultValue={product ? typeName(product.type) : ""} /></Field>
          <Field label={t("SKU")} hint={t("Your own code. No two products can have the same one.")}><Input name="sku" dir="ltr" required maxLength={60} autoCapitalize="characters" autoComplete="off" className="uppercase" defaultValue={product?.sku} /></Field>
          {!product && <Field label={t("Quantity")} hint={t("How many pieces you have now.")}><Input name="quantity" type="number" inputMode="numeric" min={0} max={1000000} step={1} required defaultValue={1} /></Field>}
          <Field label={t("Price per piece ({currency})", { currency: me.user.currency })}><Input name="price" type="number" inputMode="decimal" min={0} max={1000000} step="0.01" required defaultValue={product ? product.price / 100 : ""} /></Field>
          <Field label={t("Size")} hint={t("Optional")}><Input name="size" maxLength={30} defaultValue={product?.size ?? ""} /></Field>
          <Field label={t("Colour")} hint={t("Optional")}><Input name="color" maxLength={40} defaultValue={product?.color ?? ""} /></Field>
          <Field label={t("Warn me at")} hint={t("“Running low” shows at this many pieces or fewer.")}><Input name="lowAt" type="number" inputMode="numeric" min={0} max={1000000} step={1} required defaultValue={product?.lowAt ?? 3} /></Field>
          <Field label={t("Notes")} className="sm:col-span-2"><Textarea name="notes" rows={2} maxLength={1000} defaultValue={product?.notes ?? ""} /></Field>
        </div>
        {product && <><Checkbox name="isActive" label={t("For sale")} defaultChecked={product.isActive} /><p className="text-sm text-muted">{t("In stock: {pieces}. Change it with the Sell or Stock button, so the history stays right.", { pieces: pieces(product.quantity) })}</p></>}
      </Form>
    </Modal>
  );
}

const kindHints: Record<StockKind, string> = {
  SOLD: t("Pieces leave the stock and the money counts as a sale."), RECEIVED: t("New pieces came in."), RETURNED: t("A customer brought pieces back and got the money back."),
  DAMAGED: t("Pieces that can no longer be sold."), COUNTED: t("You counted the shelf. Type how many there really are."),
};
const kindTones: Record<StockKind, Tone> = { SOLD: "green", RECEIVED: "blue", RETURNED: "gold", DAMAGED: "red", COUNTED: "grey" };

function StockModal({ product, kind: first, currency, onClose, onSaved }: { product: Product; kind: StockKind; currency: string; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState(first);
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState(String(product.price / 100));
  const isMoney = kind === "SOLD" || kind === "RETURNED";
  const n = Number(quantity) || 0;
  const left = kind === "COUNTED" ? n : product.quantity + (kind === "SOLD" || kind === "DAMAGED" ? -n : n);
  const most = kind === "SOLD" || kind === "DAMAGED" ? product.quantity : 1000000;
  return (
    <Modal title={first === "SOLD" ? t("Record a sale") : t("Change stock")} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3 text-sm"><Picture url={product.photoUrl} /><span className="min-w-0"><span className="block break-words font-semibold">{product.name}</span><span className="block text-muted">{about(product)}, {t("in stock: {n}", { n: product.quantity })}</span></span></div>
      <Form submitLabel={kind === "SOLD" ? t("Save sale") : t("Save")} done={kind === "SOLD" ? t("Sale recorded") : t("Stock changed")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}
        onSubmit={async (v) => { await api("POST", `/products/${product.id}/stock`, { kind, quantity: n, note: v.note, ...(isMoney ? { price: Number(price), method: v.method } : {}) }); onSaved(); }}>
        <Field label={t("What happened?")} hint={kindHints[kind]}><Select value={kind} onChange={(e) => setKind(e.target.value as StockKind)}>{Object.entries(stockKinds).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</Select></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={kind === "COUNTED" ? t("Pieces there are now") : t("How many pieces")}>
            <span className="mt-1.5 flex items-center gap-2">
              <Button aria-label={t("One less")} className="size-10 shrink-0 p-0!" onClick={() => setQuantity(String(Math.max(kind === "COUNTED" ? 0 : 1, n - 1)))}><Minus size={16} /></Button>
              <Input name="quantity" type="number" inputMode="numeric" min={kind === "COUNTED" ? 0 : 1} max={most} step={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} className="mt-0! text-center" />
              <Button aria-label={t("One more")} className="size-10 shrink-0 p-0!" disabled={n >= most} onClick={() => setQuantity(String(n + 1))}><Plus size={16} /></Button>
            </span>
          </Field>
          {isMoney && <Field label={t("Price per piece ({currency})", { currency })}><Input name="price" type="number" inputMode="decimal" min={0} max={1000000} step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>}
          {isMoney && <Field label={kind === "SOLD" ? t("Paid with") : t("Paid back with")}><Select name="method">{Object.entries(paymentMethods).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</Select></Field>}
          <Field label={t("Note")} hint={t("Optional, such as an order number.")}><Input name="note" maxLength={200} /></Field>
        </div>
        <p role="status" className="flex flex-wrap justify-between gap-x-6 gap-y-1 rounded-2xl bg-gold-soft px-4 py-3 text-sm">
          <span>{t("Left in stock: {n}", { n: Math.max(0, left) })}</span>
          {isMoney && <b className="tabular-nums">{kind === "SOLD" ? t("Total") : t("To pay back")}: {minor(Math.round(n * Number(price) * 100), currency)}</b>}
        </p>
      </Form>
    </Modal>
  );
}

function HistoryCard({ me }: { me: Me }) {
  const { data, error, reload } = useApi<Movement[]>("/stock");
  usePolling(reload, LIVE);
  const [kind, setKind] = useState("");
  const [many, setMany] = useState(30);
  const rows = (data ?? []).filter((m) => !kind || m.kind === kind);
  return (
    <Card title={t("Sales and stock history")} icon={<History size={16} />} tone="gold" action={<Select aria-label={t("Filter history")} value={kind} onChange={(e) => setKind(e.target.value)} className="mt-0! w-auto!"><option value="">{t("Everything")}</option>{Object.entries(stockKinds).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}</Select>}>
      {!data ? <Loading error={error} /> : !rows.length ? <Empty>{t("Nothing recorded yet.")}</Empty> : (
        <>
          <ul className="divide-y divide-line">
            {rows.slice(0, many).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <span className="flex min-w-0 flex-1 basis-2/5 items-center gap-3 sm:basis-60"><Picture url={m.product.photoUrl} /><span className="min-w-0"><span className="block break-words font-semibold">{m.product.name}</span><span className="block break-words text-muted">{about(m.product)}</span></span></span>
                <span className="flex flex-wrap items-center gap-2 sm:w-44"><Badge tone={kindTones[m.kind]}>{t(stockKinds[m.kind])}</Badge><b className="tabular-nums" dir="ltr">{m.change > 0 ? "+" : ""}{m.change}</b></span>
                <span className="tabular-nums empty:max-sm:hidden max-sm:order-1 max-sm:text-end sm:w-32">{m.method && <><b className="block" dir="ltr">{minor(m.amount, me.user.currency)}</b><span className="text-muted">{t(paymentMethods[m.method])}</span></>}</span>
                <span className="min-w-0 text-muted max-sm:grow max-sm:basis-1/2 max-sm:text-xs sm:basis-44"><span className="block">{dateTime(m.at, me.user.timezone)}, {m.byName}</span>{m.note && <span className="block break-words text-ink">{m.note}</span>}</span>
              </li>
            ))}
          </ul>
          {rows.length > many && <p className="pt-3 text-center"><TextButton onClick={() => setMany(many + 50)}>{t("Show more")}</TextButton></p>}
          {data.length === 200 && <p className="pt-3 text-center text-sm text-muted">{t("The latest 200 changes are shown.")}</p>}
        </>
      )}
    </Card>
  );
}
