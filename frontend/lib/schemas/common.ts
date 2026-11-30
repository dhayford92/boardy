import { z } from "zod";

/** Shared building blocks. Rules mirror the backend (PasswordService.is_password_strong). */
export const emailSchema = z.string().trim().email({ message: "Enter a valid email address" });

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "At most 128 characters")
  .refine((v) => new TextEncoder().encode(v).length <= 72, "At most 72 bytes")
  .refine((v) => /[A-Z]/.test(v), "Include an uppercase letter")
  .refine((v) => /[a-z]/.test(v), "Include a lowercase letter")
  .refine((v) => /\d/.test(v), "Include a digit");

export const fullNameSchema = z.string().trim().min(1, "Name is required").max(120, "Too long");
