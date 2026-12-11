"use server";
import { revalidatePath } from "next/cache";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { rotateEnrollmentKey } from "@/lib/org";

export async function rotateKeyAction() {
  if (!(await getCurrentAdmin())) return;
  await rotateEnrollmentKey(await getDb());
  revalidatePath("/connect");
}
