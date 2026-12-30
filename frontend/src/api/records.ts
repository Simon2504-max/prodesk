import { getPrivate, patchPrivate, postPrivate } from "./client";

/** How many records one call returns. */
export const PAGE_SIZE = 50;

export interface RecordBase {
  id: string;
  name: string;
  archived_at: string | null;
}

/** What the user edits. The names are the API's: they are sent as they are. */
export interface ClientValues {
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
}

export interface ServiceValues {
  name: string;
  default_price_agorot: number;
}

export type Client = RecordBase & ClientValues;
export type Service = RecordBase & ServiceValues;

export interface ListOptions {
  includeArchived: boolean;
  offset: number;
}

export interface Resource<Values, Item extends RecordBase & Values> {
  list: (options: ListOptions) => Promise<Item[]>;
  get: (id: string) => Promise<Item>;
  create: (values: Values) => Promise<Item>;
  /** Only the fields in `changes` are sent, so the others stay as they are. */
  update: (id: string, changes: Partial<Values>) => Promise<Item>;
  setArchived: (id: string, archived: boolean) => Promise<Item>;
}

function resource<Values, Item extends RecordBase & Values>(
  path: string,
): Resource<Values, Item> {
  // The id can come from the address bar: it must stay one segment of the path.
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    list: ({ includeArchived, offset }) =>
      getPrivate(
        `${path}?limit=${PAGE_SIZE}&offset=${offset}&include_archived=${includeArchived}`,
      ),
    get: (id) => getPrivate(one(id)),
    create: (values) => postPrivate(path, values),
    update: (id, changes) => patchPrivate(one(id), changes),
    setArchived: (id, archived) =>
      postPrivate(`${one(id)}/${archived ? "archive" : "unarchive"}`),
  };
}

export const clients = resource<ClientValues, Client>("/clients");
export const services = resource<ServiceValues, Service>("/services");
