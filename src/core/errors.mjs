// Errors a person can act on. Everything else is a bug and is reported as such.
export const invalid=message=>Object.assign(new Error(message),{statusCode:400});
