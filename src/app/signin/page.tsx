import { redirect } from "next/navigation";
import Image from "next/image";
import { signIn } from "@/server/auth/config";
import { DEV_BYPASS_ENABLED, ENTRA_CONFIGURED } from "@/server/auth/config";
import { getAdminUser } from "@/server/auth/require-admin";

export const dynamic = "force-dynamic";

/**
 * Sign-in for the IDS admin console. Lives OUTSIDE /admin so it is reachable
 * without a session — everything under /admin requires one.
 *
 * External contacts never see this page: they authenticate with the token in
 * their email at /checkin/[token], which has no login of any kind.
 */
export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const params = await searchParams;
  const from = typeof params.from === "string" ? params.from : "/admin";

  // Already signed in — nothing to do here.
  if (await getAdminUser()) redirect(from);

  return (
    <main className="ids-admin relative isolate flex min-h-dvh w-full items-center justify-center overflow-hidden px-5 py-10 sm:px-10 lg:justify-end lg:px-[10vw]">
      <Image
        src="/brand/ids-login-background.jpg"
        alt=""
        fill
        priority
        sizes="100vw"
        className="-z-20 object-cover object-[42%_center]"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-slate-950/10 via-slate-950/10 to-slate-950/35" />

      <section aria-labelledby="signin-title" className="w-full max-w-[400px] rounded-[12px] border border-line bg-white px-7 py-8 shadow-[0_1px_2px_rgba(11,21,36,0.06),0_24px_64px_-16px_rgba(11,21,36,0.35)] sm:px-9 sm:py-10">
        <Image
          src="/brand/ids-orange-logo.png"
          alt="ID Sculpture"
          width={766}
          height={385}
          priority
          className="mx-auto h-auto w-[170px]"
        />
        <div className="mb-6 mt-6 border-t border-line pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">Sales Operations</p>
          <h1 id="signin-title" className="mt-2 text-[24px] font-semibold leading-tight tracking-tight text-ink">
            Opportunity Check-In
          </h1>
          <p className="mt-2 text-[14px] leading-6 text-body">
            Sign in with your IDS Microsoft account to continue.
          </p>
        </div>
        {ENTRA_CONFIGURED ? (
          <form
            action={async () => {
              "use server";
              await signIn("microsoft-entra-id", { redirectTo: from });
            }}
          >
            <button
              type="submit"
              className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-[#1b2028] px-5 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-[#2a313c] focus-visible:outline-brand"
            >
              <svg aria-hidden="true" viewBox="0 0 21 21" className="size-4">
                <rect x="0" y="0" width="10" height="10" fill="#f25022" />
                <rect x="11" y="0" width="10" height="10" fill="#7fba00" />
                <rect x="0" y="11" width="10" height="10" fill="#00a4ef" />
                <rect x="11" y="11" width="10" height="10" fill="#ffb900" />
              </svg>
              Sign in with Microsoft
            </button>
          </form>
        ) : null}

        {DEV_BYPASS_ENABLED ? (
          <>
            {ENTRA_CONFIGURED ? (
              <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.12em] text-muted">
                <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
              </div>
            ) : null}
            <form
              action={async () => {
                "use server";
                await signIn("dev-bypass", { redirectTo: from });
              }}
            >
              <button
                type="submit"
                className="inline-flex h-11 w-full items-center justify-center rounded-lg border border-line-strong bg-white px-5 text-[14px] font-semibold text-ink shadow-sm transition-colors hover:bg-canvas"
              >
                Continue as local admin
              </button>
            </form>
            <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800 ring-1 ring-amber-200">
              Development sign-in. This option does not exist in a production build.
            </p>
          </>
        ) : null}

        {!ENTRA_CONFIGURED && !DEV_BYPASS_ENABLED ? (
          <div className="rounded-lg bg-red-50 px-4 py-3 text-[14px] text-danger ring-1 ring-red-100">
            <p className="font-semibold">No sign-in method is configured.</p>
            <p className="mt-2 text-body">
              Set <code className="font-mono text-[13px]">AUTH_MICROSOFT_ENTRA_ID_ID</code> and{" "}
              <code className="font-mono text-[13px]">AUTH_MICROSOFT_ENTRA_ID_SECRET</code> for
              Entra ID, or <code className="font-mono text-[13px]">AUTH_DEV_BYPASS=true</code> for
              local development.
            </p>
          </div>
        ) : null}
        <p className="mt-7 border-t border-line pt-5 text-center text-[12px] leading-5 text-muted">IDS Sculpture · Opportunity Check-In</p>
      </section>
    </main>
  );
}
