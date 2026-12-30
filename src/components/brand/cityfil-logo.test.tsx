import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { CityfilLogo } from "./cityfil-logo";

it("loads the header logo right away, so no page shows a hole beside the name", () => {
  expect(renderToStaticMarkup(<CityfilLogo />)).toContain('loading="eager"');
});
