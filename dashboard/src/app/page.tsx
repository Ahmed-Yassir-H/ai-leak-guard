import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isSetUp } from "@/lib/org";

export default async function Home() {
  if (!(await isSetUp(await getDb()))) redirect("/setup");
  redirect((await getCurrentAdmin()) ? "/overview" : "/login");
}
