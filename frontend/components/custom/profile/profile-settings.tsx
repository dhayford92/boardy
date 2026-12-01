"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldGroup } from "@/components/ui/field";
import InputField from "@/components/custom/common/input-field";
import { changePassword, deleteAccount, removeAvatar, updateProfile } from "@/lib/actions/profile";
import { AVATAR_ACCEPT, uploadAvatar } from "@/lib/avatar";
import { queryKeys } from "@/lib/constants/query-keys";
import type { User } from "@/lib/models";
import { initials } from "@/lib/utils";
import {
  changePasswordFormSchema,
  profileSchema,
  type ChangePasswordFormInput,
  type ProfileInput,
} from "@/lib/schemas/auth";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"


export default function ProfileSettings({ user }: { user: User }) {
  return (
    <div className="flex max-w-xl">
      <Tabs defaultValue="profile" className="w-full space-y-6">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="password">Password</TabsTrigger>
          <TabsTrigger value="delete">Delete account</TabsTrigger>
        </TabsList>
        <TabsContent value="profile" className="w-full">
          <ProfileForm user={user} />
        </TabsContent>
        <TabsContent value="password" className="w-full">
          <PasswordForm hasPassword={user.has_password} />
        </TabsContent>
        <TabsContent value="delete" className="w-full">
          <DeleteAccount />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProfileForm({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const form = useForm<ProfileInput>({ resolver: zodResolver(profileSchema), values: { full_name: user.full_name } });
  const mutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.profile.me() });
      toast.success("Profile updated");
    },
  });
  return (
    <section>
      <h2 className="text-xl">Profile</h2>
      <p className="text-muted-foreground mt-1 text-sm">{user.email}</p>
      <AvatarPicker user={user} />
      <form className="mt-4" onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          <InputField control={form.control} name="full_name" label="Full name" disabled={mutation.isPending} />
          <Button type="submit" className="self-start" disabled={mutation.isPending || !form.formState.isDirty}>
            {mutation.isPending ? "Saving..." : "Save"}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}

function AvatarPicker({ user }: { user: User }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const onSaved = async (updated: User) => {
    queryClient.setQueryData(queryKeys.profile.me(), updated);
    // Member lists embed avatar URLs too.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.profile.me() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.workspaces.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.boards.all }),
    ]);
  };
  const upload = useMutation({
    mutationFn: uploadAvatar,
    onSuccess: async (updated) => {
      await onSaved(updated);
      toast.success("Profile picture updated");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Upload failed"),
    onSettled: () => {
      if (inputRef.current) inputRef.current.value = ""; // allow re-choosing the same file
    },
  });
  const remove = useMutation({
    mutationFn: removeAvatar,
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      await onSaved(result.data);
      toast.success("Profile picture removed");
    },
  });
  const busy = upload.isPending || remove.isPending;

  return (
    <div className="mt-4 flex items-center gap-4">
      <Avatar className="size-16">
        {user.avatar_url && <AvatarImage src={user.avatar_url} alt="" />}
        <AvatarFallback className="text-lg">{initials(user.full_name)}</AvatarFallback>
      </Avatar>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
          {upload.isPending ? "Uploading..." : user.avatar_url ? "Change photo" : "Upload photo"}
        </Button>
        {user.avatar_url && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => remove.mutate()}>
            {remove.isPending ? "Removing..." : "Remove"}
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={AVATAR_ACCEPT}
        className="hidden"
        aria-label="Choose a profile picture"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
        }}
      />
    </div>
  );
}

function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const queryClient = useQueryClient();
  const form = useForm<ChangePasswordFormInput>({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: { current_password: "", new_password: "", confirm_password: "" },
  });
  const mutation = useMutation({
    mutationFn: (d: ChangePasswordFormInput) =>
      changePassword({ current_password: hasPassword ? d.current_password : undefined, new_password: d.new_password }),
    onSuccess: async (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        return;
      }
      form.reset();
      await queryClient.invalidateQueries({ queryKey: queryKeys.profile.me() }); // has_password may flip
      toast.success("Password updated");
    },
  });
  return (
    <section>
      <h2 className="text-xl">{hasPassword ? "Change password" : "Set a password"}</h2>
      {!hasPassword && (
        <p className="text-muted-foreground mt-1 text-sm">You sign in with GitHub or Google. A password lets you sign in with email too.</p>
      )}
      <form className="mt-4" onSubmit={form.handleSubmit((d) => mutation.mutate(d))}>
        <FieldGroup>
          {hasPassword && (
            <InputField control={form.control} name="current_password" label="Current password" type="password" disabled={mutation.isPending} />
          )}
          <InputField control={form.control} name="new_password" label="New password" type="password" disabled={mutation.isPending} />
          <InputField control={form.control} name="confirm_password" label="Confirm new password" type="password" disabled={mutation.isPending} />
          <Button type="submit" className="self-start" disabled={mutation.isPending}>
            {mutation.isPending ? "Updating..." : "Update password"}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}

function DeleteAccount() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const mutation = useMutation({
    mutationFn: deleteAccount,
    onSuccess: (result) => {
      if (result.error !== null) {
        toast.error(result.error);
        setOpen(false);
        return;
      }
      queryClient.clear();
      router.replace("/login");
      router.refresh();
    },
  });
  return (
    <section className="border-destructive/40 rounded-lg border p-4">
      <h3 className="font-medium">Delete account</h3>
      <p className="text-muted-foreground mt-2 text-sm">
        Your personal workspace and its boards are removed. Transfer ownership of shared workspaces first.
      </p>
      <Button variant="destructive" className="mt-4" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete your account?"
        description="This signs you out everywhere and can't be undone."
        confirmLabel="Delete account"
        destructive
        pending={mutation.isPending}
        onConfirm={() => mutation.mutate()}
      />
    </section>
  );
}
