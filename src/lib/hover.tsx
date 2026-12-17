// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useState } from 'react';

type HoverableProps<T extends React.ElementType> = {
  as?: T;
  hoverStyle?: React.CSSProperties;
} & Omit<React.ComponentPropsWithoutRef<T>, 'as'>;

/** Renders `as` (default `div`) with `hoverStyle` layered over `style` while hovered,
 *  which React's inline `style` can't express. */
export function Hoverable<T extends React.ElementType = 'div'>({
  as,
  hoverStyle,
  style,
  onMouseEnter,
  onMouseLeave,
  ...rest
}: HoverableProps<T>) {
  const [hover, setHover] = useState(false);
  const Comp = (as || 'div') as React.ElementType;
  return (
    <Comp
      {...rest}
      style={hover && hoverStyle ? { ...style, ...hoverStyle } : style}
      onMouseEnter={(e: React.MouseEvent) => {
        setHover(true);
        (onMouseEnter as React.MouseEventHandler | undefined)?.(e);
      }}
      onMouseLeave={(e: React.MouseEvent) => {
        setHover(false);
        (onMouseLeave as React.MouseEventHandler | undefined)?.(e);
      }}
    />
  );
}
