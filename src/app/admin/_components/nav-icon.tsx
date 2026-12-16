import {
  Bell,
  FileText,
  FolderTree,
  LayoutDashboard,
  ScrollText,
  Settings,
  Tags,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { NavIcon } from "../_lib/nav";

const ICONS: Record<NavIcon, LucideIcon> = {
  overview: LayoutDashboard,
  notifications: Bell,
  users: Users,
  settings: Settings,
  audit: ScrollText,
  posts: FileText,
  categories: FolderTree,
  tags: Tags,
};

export function NavIconGlyph({ icon, className }: { icon: NavIcon; className?: string }) {
  const Icon = ICONS[icon];
  return <Icon aria-hidden className={className} />;
}
