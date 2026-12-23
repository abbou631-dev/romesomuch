// /api/operatori/*: the tour operators' calendar (server/operators.js).
import { json, guarded, sameOrigin } from "../../../server/common.js";
import { operatorRoutes } from "../../../server/operators.js";

export async function onRequest({ request, env, params }) {
  if (!sameOrigin(request)) return json({ error: "Origine non consentita." }, 403);
  return guarded(() => operatorRoutes(request, env, [].concat(params.path ?? [])));
}
