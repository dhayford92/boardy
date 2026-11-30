import { z } from "zod";
import { emailSchema } from "./common";

export const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80, "At most 80 characters"),
});
export type WorkspaceInput = z.infer<typeof workspaceSchema>;

/** The form takes a comma/space/newline separated string; the action splits it. */
export const inviteFormSchema = z.object({
  emails: z
    .string()
    .trim()
    .min(1, "Enter at least one email")
    .refine((v) => splitEmails(v).length <= 20, "Invite at most 20 people at a time")
    .refine((v) => splitEmails(v).every((e) => emailSchema.safeParse(e).success), "One of the emails isn't valid"),
  role: z.enum(["member", "admin"]),
});
export type InviteFormInput = z.infer<typeof inviteFormSchema>;

export function splitEmails(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}
