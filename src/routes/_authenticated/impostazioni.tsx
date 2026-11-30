import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HARDCOVER_TOKEN_KEY, normalizeHardcoverToken } from "@/lib/hardcover";

export const Route = createFileRoute("/_authenticated/impostazioni")({
  head: () => ({ meta: [{ title: "Impostazioni · La Libreria di Daniele" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const [token, setToken] = useState("");

  useEffect(() => {
    setToken(window.localStorage.getItem(HARDCOVER_TOKEN_KEY) ?? "");
  }, []);

  function saveToken(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = normalizeHardcoverToken(token);
    try {
      if (cleaned) window.localStorage.setItem(HARDCOVER_TOKEN_KEY, cleaned);
      else window.localStorage.removeItem(HARDCOVER_TOKEN_KEY);
      setToken(cleaned);
      toast.success(cleaned ? "Token Hardcover salvato" : "Token Hardcover rimosso");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossibile salvare il token in questo browser");
    }
  }

  return (
    <AppShell>
      <div className="grid gap-6">
        <header className="grid gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold">Preferenze</p>
          <h1 className="font-display text-3xl font-semibold tracking-wide">Impostazioni</h1>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>Sincronizzazione Hardcover</CardTitle>
            <CardDescription>
              Sincronizza su Hardcover solo i libri aggiunti o aggiornati con stato, voto o data di fine lettura.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveToken} className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="hardcover-token">Hardcover API Token</Label>
                <Input
                  id="hardcover-token"
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="Incolla il tuo API token"
                />
                <p className="text-sm text-muted-foreground">
                  Il token resta salvato solo in questo browser. Abilita gli scope Hardcover read:me, read:catalog,
                  read:library e write:library per identificare l&apos;account, cercare le edizioni e aggiornare la
                  libreria.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit">Salva token</Button>
                <a
                  href="https://hardcover.app/account/api"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm font-medium text-gold underline-offset-4 hover:underline"
                >
                  Crea o gestisci il token su Hardcover
                </a>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
