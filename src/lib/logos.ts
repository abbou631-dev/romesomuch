import rome from "../assets/logo.svg";
import florence from "../assets/logo-florence.svg";
import type { CityId } from "./site";

// Each city's wordmark (SO MUCH ROME, SO MUCH FLORENCE), cropped to the letters.
const logos = { rome, florence };

export const cityLogo = (city: CityId) => logos[city];
