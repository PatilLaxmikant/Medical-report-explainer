// The settings used online. Each file in ../api is one address on Vercel.
import {createHandler} from "./handler.js";
import {providersFromEnv} from "./providers.js";

export const handler = createHandler({online: true, password: process.env.APP_PASSWORD?.trim(), providers: providersFromEnv(process.env)});
