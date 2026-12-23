// The operators' calendar opens only for a signed-in operator whose access
// has not ended; the sign-in page is always reachable.
import { operatorSession } from "../../server/operators.js";
import { gate } from "../../server/gate.js";

export const onRequest = (context) => gate(context, ["/operatori/login"], async (request, env) => Boolean(await operatorSession(request, env)));
