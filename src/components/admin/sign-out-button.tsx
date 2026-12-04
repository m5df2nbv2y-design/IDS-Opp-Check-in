import { signOut } from "@/server/auth/config";

export function SignOutButton() {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/signin" });
      }}
    >
      <button
        type="submit"
        className="mt-0.5 text-[12px] text-white/50 transition-colors hover:text-white"
      >
        Sign out
      </button>
    </form>
  );
}
