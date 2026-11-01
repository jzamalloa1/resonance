import {
  BrainCircuit,
  Compass,
  Database,
  FileText,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  ShieldCheck,
  ThumbsUp,
  Workflow,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Shown on the phone's bottom bar. */
  mobile?: boolean;
  /** Arrives in a later phase: the page explains what's coming. */
  soon?: boolean;
}

export const NAV: NavItem[] = [
  { href: "/explore", label: "Explore", icon: Compass, mobile: true },
  { href: "/data", label: "Data room", icon: Database, mobile: true, soon: true },
  { href: "/dashboards", label: "Dashboards", icon: LayoutDashboard, soon: true },
  { href: "/reports", label: "Reports", icon: FileText, mobile: true, soon: true },
  { href: "/memories", label: "Memories", icon: BrainCircuit, soon: true },
  { href: "/feedback", label: "Feedback", icon: ThumbsUp, soon: true },
  { href: "/audit", label: "Audit log", icon: ShieldCheck },
];

export const NAV_FOOTER: NavItem[] = [
  { href: "/how-it-works", label: "How it works", icon: Workflow, soon: true },
  { href: "/settings", label: "Settings", icon: Settings, mobile: true },
];

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
