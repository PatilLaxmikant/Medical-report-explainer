export {handler as default} from "../server/vercel.js";
// Keep the raw request, so the size limit is checked before parsing.
export const config = {api: {bodyParser: false}};
