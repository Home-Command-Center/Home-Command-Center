export const MODULES = [
  "calendar",
  "routines",
  "chores",
  "meals",
  "lists",
  "rewards",
  "notes",
  "vault",
] as const;
export type Module = (typeof MODULES)[number];
export type Member = {
  id: string;
  name: string;
  email?: string;
  role: "admin" | "adult" | "child";
  color: string;
  has_pin?: boolean;
  preferences?: { theme?: string; widgets?: string[] };
};
export type Item = { id: string; text: string; done: boolean };
export type ResourceData = {
  title: string;
  body?: string;
  assignee?: string;
  participants?: string[];
  allDay?: boolean;
  start?: string;
  end?: string;
  location?: string;
  delivery?: string;
  date?: string;
  stars?: number;
  repeat?: string;
  steps?: string[];
  items?: Item[];
  cost?: number;
  recipe?: string;
  due?: string;
};
export type Resource = {
  id: string;
  kind: string;
  owner_id: string;
  visibility: "private" | "household";
  data: ResourceData;
  version: number;
  updated_at: string;
};
export type Bootstrap = {
  household: {
    name: string;
    settings: { modules: Module[]; timezone?: string };
  };
  members: Member[];
  resources: Resource[];
  completions: {
    resource_id: string;
    member_id: string;
    period: string;
    stars: number;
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
  }[];
  me: Member | null;
  display: boolean;
  pinSession?: boolean;
  sessionExpiresAt?: string | null;
  sessionKind?: "personal" | "pin" | "display";
  sensitiveAccess?: boolean;
  integrations: Record<string, boolean>;
};
