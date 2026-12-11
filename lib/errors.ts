/** An error whose message names no person, value or host: safe for public logs (the Actions log, a public issue). */
export class PublicError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
