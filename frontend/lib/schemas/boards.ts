import { z } from "zod";

export const boardTitleSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(120, "At most 120 characters"),
});
export type BoardTitleInput = z.infer<typeof boardTitleSchema>;
