import {
  BarChart3,
  CornerUpRight,
  FileDown,
  SearchCheck,
  Bell,
  MessagesSquare,
  ShieldAlert,
  FileText,
  Files,
  Inbox,
  FolderTree,
  Images,
  Palette,
  PenLine,
  UserPen,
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
  authors: UserPen,
  writing: PenLine,
  media: Images,
  comments: MessagesSquare,
  moderation: ShieldAlert,
  analytics: BarChart3,
  seo: SearchCheck,
  redirects: CornerUpRight,
  importer: FileDown,
  theme: Palette,
  pages: Files,
  messages: Inbox,
};

export function NavIconGlyph({ icon, className }: { icon: NavIcon; className?: string }) {
  const Icon = ICONS[icon];
  return <Icon aria-hidden className={className} />;
}
