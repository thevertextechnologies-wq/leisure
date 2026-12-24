import { useCallback, useEffect, useState } from "react";
import { api, errorText, RequestError, setCompanyId } from "./api";
import { Shell } from "./components/Shell";
import { Button, Loading } from "./components/ui";
import { FirstPasswordPage, LoginPage, SettingsPage } from "./pages/account";
import { ClientPage, MyMembershipPage } from "./pages/client";
import { AddClientModal, CredentialsModal, type Credentials } from "./pages/client-forms";
import { ClientsPage, DashboardPage, PlansPage } from "./pages/owner";
import { navigate, usePath } from "./router";
import type { Me } from "./types";

export function App() {
  const [me, setMe] = useState<Me | null | undefined>();
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const next = await api<Me>("GET", "/auth/me");
      setCompanyId(next.user.companyId);
      setMe(next);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) setMe(null);
      else setError(errorText(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (error && !me) return <main className="mx-auto max-w-md p-8 text-center"><Loading error={error} /><Button className="mt-4" onClick={load}>Try again</Button></main>;
  if (me === undefined) return <Loading />;
  if (me === null) return <LoginPage onDone={load} />;
  if (me.user.mustChangePassword) return <FirstPasswordPage me={me} onDone={load} />;
  return <Portal me={me} reload={load} />;
}

function Portal({ me, reload }: { me: Me; reload: () => void }) {
  const path = usePath();
  const [adding, setAdding] = useState(false);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const home = me.user.role === "OWNER" ? "/dashboard" : "/membership";
  useEffect(() => {
    if (path === "/") navigate(home, true);
  }, [path, home]);

  const clientId = /^\/clients\/([^/]+)$/.exec(path)?.[1];
  let page = null;
  if (path === "/settings") page = <SettingsPage me={me} onChanged={reload} />;
  else if (me.user.role === "CLIENT") page = path === "/membership" ? <MyMembershipPage me={me} /> : null;
  else if (path === "/dashboard") page = <DashboardPage me={me} />;
  else if (path === "/clients") page = <ClientsPage onAdd={() => setAdding(true)} />;
  else if (path === "/plans") page = <PlansPage me={me} />;
  else if (clientId) page = <ClientPage key={clientId} me={me} id={clientId} onCredentials={setCredentials} />;

  return (
    <Shell me={me}>
      {page ?? (path !== "/" && <div className="py-16 text-center"><h1 className="text-xl font-bold">Page not found</h1><Button className="mt-4" onClick={() => navigate(home)}>Go to the start page</Button></div>)}
      {adding && <AddClientModal me={me} onClose={() => setAdding(false)} onCreated={(id, c) => { setAdding(false); setCredentials(c); navigate(`/clients/${id}`); }} />}
      {credentials && <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />}
    </Shell>
  );
}
