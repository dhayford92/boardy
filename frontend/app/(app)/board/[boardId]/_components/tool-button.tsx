"use client";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { cn } from "@/lib/utils";

interface ToolButtonProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  isActive?: boolean;
  isDisabled?: boolean;
  side?: "right" | "top"; // tooltip side: the left toolbar uses right, the navigation bar top
}

export default function ToolButton({ label, icon: Icon, onClick, isActive, isDisabled, side = "right" }: ToolButtonProps) {
  return (
    <Hint label={label} side={side} sideOffset={side === "right" ? 14 : 8}>
      <Button
        size="icon"
        variant="ghost"
        aria-label={label}
        aria-pressed={isActive}
        disabled={isDisabled}
        onClick={onClick}
        className={cn(isActive && "bg-blue-500/20 text-blue-800 hover:bg-blue-500/20 hover:text-blue-800 dark:text-blue-200")}
      >
        <Icon />
      </Button>
    </Hint>
  );
}
