import { z } from "zod";
import { emailSchema, fullNameSchema, passwordSchema } from "./common";

// API payload schemas (snake_case = backend field names).
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  full_name: fullNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

// Client-only confirm fields live in separate *FormSchema variants (keeps payloads clean).
export const resetPasswordFormSchema = z
  .object({ password: passwordSchema, confirm_password: z.string() })
  .refine((v) => v.password === v.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
  });
export type ResetPasswordFormInput = z.infer<typeof resetPasswordFormSchema>;

export const profileSchema = z.object({ full_name: fullNameSchema });
export type ProfileInput = z.infer<typeof profileSchema>;

export const changePasswordFormSchema = z
  .object({
    current_password: z.string(),
    new_password: passwordSchema,
    confirm_password: z.string(),
  })
  .refine((v) => v.new_password === v.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
  });
export type ChangePasswordFormInput = z.infer<typeof changePasswordFormSchema>;
