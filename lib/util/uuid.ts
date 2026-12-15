/** A whole UUID in lower case, as Postgres prints one. Build `new RegExp(UUID.source, 'i')` to accept any case. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
