// Copyright (c) 2026 EdithMay. All rights reserved.
// Project ownership notice: see COPYRIGHT.md at the repository root.

import { Minus, Plus } from "lucide-react";

export default function FontSizeControl({
  size,
  onChange,
}: {
  size: number;
  onChange: (size: number) => void;
}) {
  return (
    <div className="font-size-control" role="group" aria-label="系统字号">
      <button
        type="button"
        aria-label="减小系统字号"
        title="减小字号"
        disabled={size <= 12}
        onClick={() => onChange(Math.max(12, size - 1))}
      >
        <Minus size={15} />
      </button>
      <button
        type="button"
        className="font-size-value"
        aria-label={`系统字号 ${size}px，点击恢复 18px`}
        title="恢复 18px"
        onClick={() => onChange(18)}
      >
        字号 {size}px
      </button>
      <button
        type="button"
        aria-label="增大系统字号"
        title="增大字号"
        disabled={size >= 26}
        onClick={() => onChange(Math.min(26, size + 1))}
      >
        <Plus size={15} />
      </button>
    </div>
  );
}
