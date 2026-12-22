import { redirect } from "next/navigation";

export default function DeprecatedHostMembersRedirect() {
  redirect("/admin");
}
