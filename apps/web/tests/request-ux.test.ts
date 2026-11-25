import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  canCancelTouristRequest,
  canCreateTouristGuideRequest,
  canGuideClarifyRequest,
  canGuideRespondToRequest,
  preferredDateBounds,
  touristRequestExplorePaths,
} from "../src/views/request-ux.ts";

describe("request pages and account boundaries", () => {
  it("shows request creation only for a restored TOURIST session", () => {
    assert.equal(canCreateTouristGuideRequest("TOURIST", true), true);
    assert.equal(canCreateTouristGuideRequest("TOURIST", false), false);
    assert.equal(canCreateTouristGuideRequest("GUIDE", true), false);
    assert.equal(canCreateTouristGuideRequest("ADMIN", true), false);
    assert.equal(canCreateTouristGuideRequest(undefined, true), false);
  });

  it("exposes only lifecycle-appropriate participant actions", () => {
    assert.equal(canCancelTouristRequest("PENDING"), true);
    assert.equal(canCancelTouristRequest("ACCEPTED"), true);
    assert.equal(canCancelTouristRequest("DECLINED"), false);
    assert.equal(canCancelTouristRequest("CANCELLED"), false);
    assert.equal(canGuideRespondToRequest("PENDING"), true);
    assert.equal(canGuideRespondToRequest("ACCEPTED"), false);
    assert.equal(canGuideClarifyRequest("ACCEPTED", false), true);
    assert.equal(canGuideClarifyRequest("ACCEPTED", true), false);
    assert.equal(canGuideClarifyRequest("PENDING", false), false);
  });

  it("limits the optional preferred date to the server's 365-day window", () => {
    assert.deepEqual(preferredDateBounds(new Date("2026-11-24T16:30:00.000Z")), {
      min: "2026-11-24",
      max: "2027-11-24",
    });
  });

  it("builds the exact public service and guide routes and omits missing destinations", () => {
    const request = {
      service: { id: "b12c999a-f1da-4d28-9e5b-0903d01fb855" },
      guide: { id: "c12c999a-f1da-4d28-9e5b-0903d01fb855" },
    };
    for (const status of ["PENDING", "ACCEPTED", "DECLINED", "CANCELLED"] as const) {
      assert.deepEqual(touristRequestExplorePaths({ ...request, status }), {
        servicePath: `/services/${request.service.id}`,
        guidePath: `/guides/${request.guide.id}`,
      });
    }
    assert.deepEqual(touristRequestExplorePaths({ service: { id: null }, guide: { id: null } }), {
      servicePath: null,
      guidePath: null,
    });
  });

  it("wires private request views behind role-aware routes and makes contact scope clear", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const serviceDetail = await readFile(
      new URL("../src/views/GuideServiceDiscovery.tsx", import.meta.url),
      "utf8",
    );
    const guideView = await readFile(
      new URL("../src/views/GuideRequests.tsx", import.meta.url),
      "utf8",
    );
    const touristView = await readFile(
      new URL("../src/views/TouristRequests.tsx", import.meta.url),
      "utf8",
    );
    const application = await readFile(
      new URL("../src/views/GuideApplication.tsx", import.meta.url),
      "utf8",
    );
    assert.match(app, /requiredRole="TOURIST"/);
    assert.match(app, /requiredRole="GUIDE"/);
    assert.match(serviceDetail, /not a booking or reservation/);
    assert.match(guideView, /tourist\?\.displayName/);
    assert.doesNotMatch(guideView, /tourist\.email|tourist\.phone/);
    assert.match(touristView, /request\.businessContact/);
    assert.match(touristView, /Continue exploring/);
    assert.match(touristView, /href=\{explorePaths\.servicePath\}/);
    assert.match(touristView, /href=\{explorePaths\.guidePath\}/);
    assert.match(touristView, /Service link unavailable/);
    assert.match(touristView, /Guide profile link unavailable/);
    assert.ok(touristView.indexOf("Continue exploring") < touristView.indexOf("Cancel request"));
    assert.match(
      touristView,
      /earlier inquiry response does\s+not guarantee that either listing is still available/,
    );
    assert.ok(
      app.includes(String.raw`const guideDetailMatch = path.match(/^\/guides\/([^/]+)$/);`),
    );
    assert.ok(
      app.includes(
        String.raw`const guideServiceDetailMatch = path.match(/^\/services\/([^/]+)$/);`,
      ),
    );
    assert.match(application, /does not copy your private account\s+phone number/);
    assert.match(application, /Off by default/);
    assert.match(application, /Public makes it visible to anyone/i);
  });

  it("connects guide contact settings to a dedicated GUIDE-only route and visible navigation", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const application = await readFile(
      new URL("../src/views/GuideApplication.tsx", import.meta.url),
      "utf8",
    );
    const contactPage = await readFile(
      new URL("../src/views/GuideBusinessContact.tsx", import.meta.url),
      "utf8",
    );
    assert.match(app, /href: "\/guide\/contact"/);
    assert.match(
      app,
      /path === "\/guide\/contact"[\s\S]*?requiredRole="GUIDE"[\s\S]*?<GuideBusinessContactPage/,
    );
    assert.match(application, /Manage business contact/);
    assert.match(application, /value="PRIVATE"/);
    assert.match(application, /value="AFTER_ACCEPTANCE"/);
    assert.match(application, /value="PUBLIC"/);
    assert.match(application, /Enable contact sharing/);
    assert.match(application, /Business phone\s+<span[^>]*>\(optional\)/);
    assert.match(application, /WhatsApp number\s+<span[^>]*>\(optional\)/);
    assert.match(contactPage, /<GuideBusinessContactEditor\s*\/>/);
  });

  it("groups every guide destination in the accessible desktop and mobile dashboard navigation", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const desktopNavigation = app.match(
      /<nav className="hidden items-center[\s\S]*?aria-label="Main navigation">([\s\S]*?)<\/nav>/,
    )?.[1];
    const destinations = [...app.matchAll(/\{ label: "([^"]+)", href: "(\/guide\/[^"]+)" \}/g)].map(
      ([, label, href]) => [label, href],
    );

    assert.deepEqual(destinations, [
      ["My Profile", "/guide/application"],
      ["Business Contact", "/guide/contact"],
      ["My Services", "/guide/services"],
      ["Incoming Requests", "/guide/requests"],
      ["Incoming Bookings", "/guide/bookings"],
    ]);
    assert.ok(desktopNavigation);
    assert.match(desktopNavigation, /Guide Dashboard/);
    assert.match(desktopNavigation, /guideDashboardDestinations\.map/);
    assert.doesNotMatch(
      desktopNavigation,
      /Guide profile|Business contact|My services|Incoming requests/,
    );
    assert.match(desktopNavigation, /aria-expanded=\{guideDropdownOpen\}/);
    assert.match(desktopNavigation, /aria-controls="guide-dashboard-menu"/);
    assert.match(app, /guideDropdownMenuRef\.current\?\.querySelector/);
    assert.match(app, /event\.key === "Escape"/);
    assert.match(app, /document\.addEventListener\("pointerdown", onPointerDown\)/);
    assert.match(desktopNavigation, /aria-current=\{isActive \? "page" : undefined\}/);

    assert.match(
      app,
      /aria-label="Explore NaiTour"[\s\S]*?aria-expanded=\{mobileGuideOpen\}[\s\S]*?Guide Dashboard/,
    );
    assert.match(
      app,
      /id="mobile-guide-dashboard"[\s\S]*?aria-label="Guide Dashboard"[\s\S]*?hidden=\{!mobileGuideOpen\}[\s\S]*?guideDashboardDestinations\.map/,
    );
    for (const route of [
      "/guide/application",
      "/guide/contact",
      "/guide/services",
      "/guide/requests",
      "/guide/bookings",
    ]) {
      assert.ok(app.includes(`href: "${route}"`));
    }
    assert.match(app, /onNavigate\("\/tourist\/bookings"\)/);
    assert.match(app, /My Bookings/);
  });

  it("routes service details with the restored account and exposes the request form action", async () => {
    const app = await readFile(new URL("../src/App.tsx", import.meta.url), "utf8");
    const serviceDetail = await readFile(
      new URL("../src/views/GuideServiceDiscovery.tsx", import.meta.url),
      "utf8",
    );
    assert.ok(
      app.includes("const guideServiceDetailMatch = path.match(/^\\/services\\/([^/]+)$/);"),
    );
    assert.match(
      app,
      /guideServiceDetailMatch \? \([\s\S]*?<GuideServiceDiscoveryPage[\s\S]*?serviceId=\{guideServiceDetailMatch\[1\]\}[\s\S]*?session=\{session\}[\s\S]*?authReady=\{/,
    );
    assert.match(serviceDetail, /session\.user\.role === "TOURIST"[\s\S]*?Send a request/);
    assert.match(serviceDetail, /Sign in to send a request/);
    assert.match(serviceDetail, /id="service-request-form"[\s\S]*?Message to the guide/);
    assert.match(serviceDetail, /id="request-message"/);
    assert.match(serviceDetail, /Preferred date[\s\S]*?\(optional\)/);
  });
});
