import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Logo } from "@/components/Logo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getCurrentProfile, homeFor, signIn } from "@/lib/auth";
import { translateError } from "@/lib/errors";
import { pageHead } from "@/lib/head";

export const Route = createFileRoute("/")({
  head: pageHead("login"),
  // The Supabase session lives in the browser, so auth-aware routes render client-side.
  ssr: false,
  beforeLoad: async ({ context }) => {
    const profile = await getCurrentProfile(context.queryClient);
    if (profile?.actif) throw redirect({ to: homeFor(profile.role) });
  },
  component: Login,
});

function Login() {
  const { t } = useTranslation();
  const { queryClient } = Route.useRouteContext();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const profile = await signIn(queryClient, email.trim(), password);
      navigate({ to: homeFor(profile.role) });
    } catch (err) {
      toast.error(err instanceof Error ? translateError(err) : t("login.failed"));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="grid min-h-screen bg-gradient-frost lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-ice p-12 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3 font-display text-2xl font-bold">
          <img
            src="/logo-mark.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-2xl bg-white p-1.5 shadow-ice"
          />
          IceFlow
        </div>
        <div>
          <h2 className="font-display text-5xl font-semibold leading-tight">
            {t("login.tagline1")}
            <br />
            {t("login.tagline2")}
          </h2>
          <p className="mt-4 max-w-md text-primary-foreground/80">{t("login.pitch")}</p>
        </div>
        <p className="text-sm text-primary-foreground/70">{t("login.copyright")}</p>
        <div className="pointer-events-none absolute -end-24 -top-24 size-96 rounded-full bg-primary-foreground/10 blur-2xl" />
      </div>
      <div className="flex flex-col items-center justify-center gap-4 p-5">
        <div className="flex w-full max-w-md justify-end">
          <LanguageSwitcher />
        </div>
        <Card className="w-full max-w-md p-6 shadow-ice sm:p-8">
          <Logo className="mb-6" />
          <h1 className="font-display text-2xl font-semibold">{t("login.title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("login.subtitle")}</p>
          <form onSubmit={submit} className="mt-6 grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="email">{t("common.email")}</Label>
              <Input
                id="email"
                type="email"
                dir="ltr"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pwd">{t("common.password")}</Label>
              <Input
                id="pwd"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              size="lg"
              className="mt-2 bg-gradient-ice shadow-ice"
              disabled={loading}
            >
              {loading ? t("login.submitting") : t("login.submit")}
            </Button>
            <p className="text-center text-xs text-muted-foreground">{t("login.accountByAdmin")}</p>
          </form>
        </Card>
      </div>
    </div>
  );
}
