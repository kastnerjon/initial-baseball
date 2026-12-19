'use client';

import React, { useEffect, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';

/** Mount the tutorial once after its destination is known, retaining inline
 * help on routes without public navigation. */
export function DailyBannerHelp({ children }: { children: JSX.Element }): JSX.Element | null {
  const [target, setTarget] = useState<HTMLElement | null | undefined>(undefined);
  useEffect(() => { setTarget(document.getElementById('daily-navigation-help')); }, []);
  if (target === undefined) return null;
  if (target === null) return <div className="refined-help">{children}</div>;
  return createPortal(children, target) as JSX.Element;
}
