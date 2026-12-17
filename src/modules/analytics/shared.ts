/** Client-safe report types. Definitions are shown in the UI. */
export interface TotalsDTO {
  pageviews: number;
  articleViews: number;
  /** Sum of daily unique visitors (cookieless ids rotate daily, so one person on two days counts twice). */
  visitors: number;
  sessions: number;
  /** One page view and under 10 s engaged. Null when there are no sessions. */
  bounceRate: number | null;
  /** 10 s or more engaged, two or more page views, or an action. */
  engagedRate: number | null;
  avgEngagedSec: number | null;
  /** Article completions per article view. */
  completionRate: number | null;
  completions: number;
  scroll: { 25: number; 50: number; 75: number; 100: number };
  clicks: { internal: number; external: number };
  shares: number;
  comments: number;
  likes: number;
  bookmarks: number;
  searches: number;
}

export interface DailyPoint extends TotalsDTO {
  day: string;
}

export interface RankedRow {
  key: string;
  label: string;
  pageviews: number;
  visitors: number;
  sessions: number;
  articleViews: number;
  engagedRate: number | null;
  avgEngagedSec: number | null;
  completionRate: number | null;
  engagements: number;
  href?: string | null;
}

interface ReportBase {
  range: { from: string; to: string };
  /** True when more days were missing from the roll-ups than one request will compute. */
  incomplete: boolean;
  totals: TotalsDTO;
  previous: TotalsDTO;
  daily: DailyPoint[];
}

export interface SiteReport extends ReportBase {
  posts: RankedRow[];
  sources: RankedRow[];
  referrers: RankedRow[];
  campaigns: RankedRow[];
  devices: RankedRow[];
  countries: RankedRow[];
  searches: { query: string; count: number }[];
}

export interface PostReport extends ReportBase {
  post: { id: string; title: string; slug: string; published: boolean };
  comparison: {
    siteAvgPostViews: number;
    siteAvgEngagedSec: number | null;
    siteCompletionRate: number | null;
    categoryAvgEngagedSec: number | null;
    categoryCompletionRate: number | null;
  };
}

export interface AuthorReport extends ReportBase {
  posts: RankedRow[];
}

export interface RealtimeReport {
  activeVisitors: number;
  pageviews: number;
  /** Page views per minute, oldest first (30 entries). */
  perMinute: number[];
  topPages: { path: string; views: number }[];
}
