/** What the open organization is: a gym or a store. Switching organization loads the portal again. */
import { gymJobs, productTypes, roleLabels, staffRoles, storeJobs, storeRoleLabels, storeRoles, type BusinessKind, type Role } from "../../shared/config";
import { t } from "./i18n";

let kind: BusinessKind = "GYM";
export const setBusiness = (next: BusinessKind) => { kind = next; };
export const isStore = () => kind === "STORE";

type StaffRole = keyof typeof staffRoles;
export const roleName = (role: Role) => t((isStore() && (storeRoleLabels as Partial<Record<Role, string>>)[role]) || roleLabels[role]);
/** The roles that can be given here, with what each one reaches. */
export const rolesHere = () => (isStore() ? storeRoles : staffRoles) as Partial<Record<StaffRole, string>>;
export const jobsHere = (): { title: string; role: StaffRole }[] => (isStore() ? storeJobs : gymJobs);

/** Suggested types are saved in English and shown in the language of the person looking. */
export const typeName = (type: string) => (productTypes.includes(type) ? t(type) : type);
export const typeKey = (name: string) => productTypes.find((type) => t(type) === name.trim()) ?? name.trim();
