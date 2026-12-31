import { lazy, Suspense, useCallback, useEffect, useState, type ComponentType } from "react";
import { t } from "./i18n";
import { api, errorText, prefetch, RequestError, setCompanyId, usePolling } from "./api";
import { isEditing } from "./editing";
import { Backdrop, canOpen, screenData, Shell } from "./components/Shell";
import { setBusiness } from "./business";
import { setCalendarZone } from "./components/calendar";
import { setTypist } from "./components/suggest";
import { Button, Loading, PageLoading, Skeleton, toast } from "./components/ui";
import { FirstPasswordPage, LoginPage, SettingsPage } from "./pages/account";
import type { Credentials } from "./pages/client-forms";
import { navigate, usePath } from "./router";
import type { Me } from "./types";

/** Each screen is its own file, loaded when it is needed and in the background once the portal is open. */
const loaders = new Set<() => Promise<unknown>>();
const loaded = new Map<unknown, unknown>();
function screen<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  const file = () => load().then((m) => (loaded.set(load, m), m));
  loaders.add(file);
  const Later = lazy(async () => ({ default: (await file())[name] as ComponentType<any> }));
  function Screen(props: object) {
    // A file that is already here is used directly: React holds back anything that waited for at least 300 ms.
    const [Page] = useState(() => ((loaded.get(load) as M | undefined)?.[name] as ComponentType<any> | undefined) ?? Later);
    return <Page {...props} />;
  }
  return Screen as unknown as M[K];
}
const activityFile = () => import("./pages/activity");
const ActivityPage = screen(activityFile, "ActivityPage");
const announcementsFile = () => import("./pages/announcements");
const AnnouncementsPage = screen(announcementsFile, "AnnouncementsPage");
const attendanceFile = () => import("./pages/attendance");
const AttendancePage = screen(attendanceFile, "AttendancePage");
const boardsFile = () => import("./pages/boards");
const BoardPage = screen(boardsFile, "BoardPage");
const BoardsPage = screen(boardsFile, "BoardsPage");
const chatFile = () => import("./pages/chat");
const ChatPage = screen(chatFile, "ChatPage");
const checkinsFile = () => import("./pages/checkins");
const CheckInsPage = screen(checkinsFile, "CheckInsPage");
const classesFile = () => import("./pages/classes");
const ClassesPage = screen(classesFile, "ClassesPage");
const MyClassesPage = screen(classesFile, "MyClassesPage");
const clientFile = () => import("./pages/client");
const ClientPage = screen(clientFile, "ClientPage");
const MyMembershipPage = screen(clientFile, "MyMembershipPage");
const clientFormsFile = () => import("./pages/client-forms");
const AddClientModal = screen(clientFormsFile, "AddClientModal");
const CredentialsModal = screen(clientFormsFile, "CredentialsModal");
const dashboardFile = () => import("./pages/dashboard");
const DashboardPage = screen(dashboardFile, "DashboardPage");
const InquiriesPage = screen(() => import("./pages/inquiries"), "InquiriesPage");
const ownerFile = () => import("./pages/owner");
const ClientsPage = screen(ownerFile, "ClientsPage");
const PlansPage = screen(ownerFile, "PlansPage");
const paymentsFile = () => import("./pages/payments");
const PaymentsPage = screen(paymentsFile, "PaymentsPage");
const ReceiptPage = screen(() => import("./pages/receipt"), "ReceiptPage");
const ProductsPage = screen(() => import("./pages/products"), "ProductsPage");
const WhatsAppPage = screen(() => import("./pages/whatsapp"), "WhatsAppPage");
const reportsFile = () => import("./pages/reports");
const ReportsPage = screen(reportsFile, "ReportsPage");
const staffFile = () => import("./pages/staff");
const StaffPage = screen(staffFile, "StaffPage");
const ticketsFile = () => import("./pages/tickets");
const TicketsPage = screen(ticketsFile, "TicketsPage");
const trainingFile = () => import("./pages/training");
const TrainingPage = screen(trainingFile, "TrainingPage");

export function App() {
  const [me, setMe] = useState<Me | null | undefined>();
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    // Ask for the screen's own data at the same time as the account, not after it.
    const first = localStorage.getItem("leisure.signedIn") && screenData(window.location.pathname);
    if (first) prefetch(first);
    try {
      const next = await api<Me>("GET", "/auth/me");
      setCompanyId(next.user.companyId);
      setBusiness(next.user.kind);
      setTypist(next.user);
      setCalendarZone(next.user.timezone);
      localStorage.setItem("leisure.signedIn", "1");
      setMe(next);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) {
        localStorage.removeItem("leisure.signedIn");
        setMe(null);
      }
      else setError(errorText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  // A new role, name or module reaches an open portal too.
  const refresh = useCallback(() => void api<Me>("GET", "/auth/me").then((next) => {
    if (isEditing()) return;
    setBusiness(next.user.kind);
    setCalendarZone(next.user.timezone);
    setMe((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, () => {}), []);
  usePolling(refresh, me ? 60 : 0);

  if (error && !me) return <main className="mx-auto max-w-md p-8 text-center"><Loading error={error} /><Button className="mt-4" onClick={load}>{t("Try again")}</Button></main>;
  if (me === undefined) return <Starting />;
  if (me === null) return <LoginPage onDone={load} />;
  if (me.user.mustChangePassword) return <FirstPasswordPage me={me} onDone={load} />;
  return <Portal me={me} reload={load} />;
}

const Starting = () => (
  <div role="status" className="min-h-dvh p-3 lg:ps-[284px]">
    <Backdrop /><span className="sr-only">{t("Loading")}</span>
    <div className="dark-panel fixed inset-y-3 start-3 w-[248px] rounded-3xl max-lg:hidden" />
    <Skeleton className="mb-6 h-13 rounded-full" />
    <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
    <div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
  </div>
);

function Portal({ me, reload }: { me: Me; reload: () => void }) {
  const path = usePath();
  const [adding, setAdding] = useState<boolean | { name: string; phone: string | null; inquiryId: string }>(false);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const isClient = me.user.role === "CLIENT";
  const home = isClient ? "/membership" : "/dashboard";
  useEffect(() => {
    if (path === "/") navigate(home, true);
  }, [path, home]);

  useEffect(() => {
    const timer = setTimeout(() => loaders.forEach((load) => void load().catch(() => {})), 1500);
    return () => clearTimeout(timer);
  }, []);

  const [, section, id, rest] = path.split("/");
  const pages: Record<string, () => React.ReactNode> = {
    dashboard: () => <DashboardPage me={me} onAddClient={() => setAdding(true)} />,
    membership: () => <MyMembershipPage me={me} />,
    clients: () => id ? <ClientPage key={id} me={me} id={id} onCredentials={setCredentials} /> : <ClientsPage me={me} onAdd={() => setAdding(true)} />,
    inquiries: () => <InquiriesPage me={me} onAddClient={setAdding} />,
    checkins: () => <CheckInsPage me={me} />,
    training: () => <TrainingPage me={me} />,
    classes: () => isClient ? <MyClassesPage me={me} /> : <ClassesPage me={me} />,
    products: () => <ProductsPage me={me} />,
    plans: () => <PlansPage me={me} />,
    payments: () => id ? <ReceiptPage me={me} id={id} /> : <PaymentsPage me={me} />,
    whatsapp: () => <WhatsAppPage me={me} chatId={id} />,
    boards: () => id ? <BoardPage key={id} me={me} id={id} /> : <BoardsPage me={me} />,
    chat: () => <ChatPage me={me} roomId={id} />,
    tickets: () => <TicketsPage me={me} openId={id} />,
    announcements: () => <AnnouncementsPage me={me} />,
    attendance: () => <AttendancePage me={me} />,
    staff: () => <StaffPage me={me} onCredentials={setCredentials} />,
    reports: () => <ReportsPage me={me} />,
    activity: () => <ActivityPage me={me} />,
    settings: () => <SettingsPage me={me} section={id} onChanged={reload} />,
  };
  const withDetails = ["clients", "payments", "boards", "chat", "tickets", "settings", "whatsapp"];
  // Receipts are open to clients too, although the payments page is not.
  const allowed = canOpen(me, path) || (section === "payments" && !!id && me.user.modules.includes("payments"));
  const page = allowed && !rest && (!id || withDetails.includes(section)) ? pages[section]?.() : null;

  return (
    <Shell me={me}>
      <Suspense fallback={<PageLoading />}>{page}</Suspense>
      {!page && (path !== "/" && <div className="py-16 text-center"><h1 className="text-xl font-bold">{t("Page not found")}</h1><Button className="mt-4" onClick={() => navigate(home)}>{t("Go to the start page")}</Button></div>)}
      <Suspense>
      {adding && <AddClientModal me={me} start={adding === true ? null : adding} onClose={() => setAdding(false)} onCreated={(clientId, c, paymentId) => { if (adding !== true) void api("PUT", `/inquiries/${adding.inquiryId}/status`, { status: "JOINED" }).catch((e) => toast(errorText(e), true)); setAdding(false); setCredentials(c); navigate(paymentId ? `/payments/${paymentId}` : `/clients/${clientId}`); }} />}
      {credentials && <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />}
      </Suspense>
    </Shell>
  );
}
