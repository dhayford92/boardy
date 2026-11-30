"use client";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Controller, type Control, type FieldValues, type Path } from "react-hook-form";

interface InputFieldProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  type?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  min?: number;
}

/**
 * Canonical InputField, made generic: react-hook-form 7.92's Control<T> is no longer
 * assignable to Control<any>, and a generic also type-checks `name` against the form.
 */
export default function InputField<T extends FieldValues>({
  control,
  name,
  label,
  placeholder,
  className,
  disabled,
  type,
  min,
}: InputFieldProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid} className={className}>
          <FieldLabel>{label}</FieldLabel>
          <Input
            {...field}
            placeholder={placeholder}
            disabled={disabled}
            type={type}
            min={min}
            aria-invalid={fieldState.invalid}
          />
          {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
        </Field>
      )}
    />
  );
}
