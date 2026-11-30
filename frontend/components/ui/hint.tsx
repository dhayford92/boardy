"use client";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

interface HintProps {
  children: React.ReactNode;
  label: string;
  side?: "left" | "right" | "top" | "bottom";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
}

/** Tooltip shorthand for icon buttons. The TooltipProvider lives in the root layout. */
export function Hint({ children, label, side = "bottom", align = "center", sideOffset = 0, alignOffset = 0 }: HintProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align} sideOffset={sideOffset} alignOffset={alignOffset}>
        <p className="font-medium">{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}
