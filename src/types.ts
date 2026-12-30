export const MODULES = [
  "calendar",
  "routines",
  "chores",
  "habits",
  "meals",
  "lists",
  "packages",
  "rewards",
  "notes",
  "vault",
] as const;
export type Module = (typeof MODULES)[number];
export const MODULE_LABELS: Record<Module, string> = {
  calendar: "Calendar",
  routines: "Routines",
  chores: "Chores",
  habits: "Habits",
  meals: "Meal planner",
  lists: "Lists",
  packages: "Packages",
  rewards: "Stars & rewards",
  notes: "Notes",
  vault: "Private space",
};
/** Overview cards until a person chooses their own. */
export const DEFAULT_WIDGETS: Module[] = [
  "calendar",
  "chores",
  "meals",
  "rewards",
];
export type Member = {
  id: string;
  name: string;
  email?: string;
  role: "admin" | "adult" | "child";
  color: string;
  has_pin?: boolean;
  avatar_version?: string;
  /** Where the picture comes from: upload, gravatar, emoji, … */
  avatar_source?: string;
  allowed_modules?: Module[] | null;
  preferences?: {
    theme?: string;
    widgets?: string[];
    /** A child's jobs as big pictures; see showsPictures. */
    pictures?: boolean;
  };
};
/** Younger children, who only have a PIN, start with the picture view. */
export const showsPictures = (me: Member | null) =>
  me?.role === "child" && (me.preferences?.pictures ?? !me.email);
/** Meals of the day, in the order the planner shows them. */
export const MEAL_SLOTS = ["breakfast", "lunch", "dinner"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];
export type Item = { id: string; text: string; done: boolean };
export type ResourceData = {
  title: string;
  /** Picture shown beside the item; automatic from the title when unset. */
  emoji?: string;
  body?: string;
  assignee?: string;
  participants?: string[];
  allDay?: boolean;
  start?: string;
  end?: string;
  location?: string;
  delivery?: string;
  /** On imported events: this person may say who it is for, and someone has. */
  canChoosePeople?: boolean;
  peopleChosen?: boolean;
  date?: string;
  stars?: number;
  /** "daily", "weekly", "once", or "days" for the weekdays in `days`. */
  repeat?: string;
  /** Selected weekdays: 1 for Monday to 7 for Sunday. */
  days?: number[];
  steps?: string[];
  items?: Item[];
  cost?: number;
  /** Which meal of the day; dinner when missing. */
  slot?: MealSlot;
  recipe?: string;
  due?: string;
  /** Packages. */
  carrier?: string;
  tracking?: string;
  /** The date it should arrive. */
  expected?: string;
  status?: "ordered" | "shipped" | "out" | "delivered" | "problem";
  /** The household date it got this status; set by the server. */
  statusOn?: string;
};
export type Resource = {
  id: string;
  kind: string;
  owner_id: string;
  visibility: "private" | "household";
  shares?: Record<string, "view" | "edit">;
  data: ResourceData;
  version: number;
  updated_at: string;
};
/** A link an admin made so this person could choose a new password. */
export type ResetLink = {
  id: string;
  made_by: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  cancelled_at: string | null;
  open: boolean;
};
export type Bootstrap = {
  household: {
    name: string;
    settings: {
      modules: Module[];
      theme?: string;
      /** Themes members may pick; every theme when missing. */
      memberThemes?: string[] | null;
      timezone?: string;
      /** Children may sign in with their PIN; on when missing. */
      childSignIn?: boolean;
      /** When wall screens go dark. */
      night?: { on: boolean; from: string; to: string };
      weather?: {
        label: string;
        unit?: "celsius" | "fahrenheit";
        places?: { name: string; query: string }[];
      };
    };
  };
  members: Member[];
  resources: Resource[];
  completions: {
    resource_id: string;
    member_id: string;
    period: string;
    /** The household date it was for; missing on some older ones. */
    local_date?: string | null;
    stars: number;
    /** Missing until the server has confirmed it. */
    created_at?: string;
    /** What was finished; left out when this person may not see it. */
    kind?: string;
    title?: string;
    emoji?: string;
    repeat?: string;
  }[];
  /** Every completion from this moment on is in `completions`. Older ones are
   *  there only to keep a one-time task finished; /stars has the rest. */
  starsSince?: string;
  /** Connected calendars this person may see. */
  connectedCalendars?: {
    id: string;
    member_id: string;
    provider: string;
    name: string;
    writable: boolean;
  }[];
  progress?: {
    resource_id: string;
    member_id: string;
    period: string;
    steps: number[];
  }[];
  balances: { id: string; balance: string }[];
  redemptions: {
    id: string;
    member_id: string;
    title: string;
    cost: number;
    fulfilled: boolean;
    created_at?: string;
  }[];
  me: Member | null;
  display: boolean;
  deviceTheme?: string | null;
  displayMode?: "hub" | "board" | "calendar";
  pinSession?: boolean;
  sessionExpiresAt?: string | null;
  sessionKind?: "personal" | "pin" | "display";
  sensitiveAccess?: boolean;
  /** What this person must be told about their own account; never cached. */
  recovery?: { links: ResetLink[]; codeUsedAt: string | null };
  /** Admins only: the setup step still open, or null. */
  setup?: {
    step: "modules" | "people" | "calendars" | "look" | "backups" | "finish";
    later: string[];
  } | null;
  /** Admins only: why automatic backups need attention, or null. */
  backupProblem?: string | null;
  integrations: Record<string, boolean>;
};
