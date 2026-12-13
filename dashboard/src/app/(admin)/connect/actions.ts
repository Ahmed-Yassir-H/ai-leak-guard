"use server";
import { revalidatePath } from "next/cache";
import { requireAdminAction } from "@/lib/auth/guard";
import { logActivity } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { rotateEnrollmentKey } from "@/lib/org";

export async function rotateKeyAction() {
  const admin = await requireAdminAction();
  if (!admin) return;
  const db = await getDb();
  await rotateEnrollmentKey(db);
  await logActivity(db, { adminId: admin.id, action: "key_replaced", detail: "Browsers need the new key" });
  revalidatePath("/connect");
}
