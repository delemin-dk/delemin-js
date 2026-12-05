// Using an OAuth 2.1 access token (scope »api«) instead of an API key – e.g. in an app where your users sign in with delemin.
// The function is called before every request, so it can return a refreshed token.
import { Delemin } from "@delemin/sdk";

declare function currentAccessToken(): Promise<string>; // your token store

const delemin = new Delemin({ accessToken: () => currentAccessToken(), userAgent: "acme-crm/2.1" });
console.log(await delemin.getCompanyEvents("24256790"));
