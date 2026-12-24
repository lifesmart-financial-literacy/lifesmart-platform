import { ukDate, ukTime } from "../../../ui/format";

export type OrgOption = { id: string; name: string };

export const moment = (iso: string) => `${ukDate(iso)}, ${ukTime(iso)}`;
