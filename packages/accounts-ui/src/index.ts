/**
 * LifeSmart account components for any app, as web components. Import this file once, then use
 * the elements in HTML, React, Vue or anything else. Guide: README.md.
 */
import {
  type AccountSession,
  type AccountsClient,
  createAccountsClient,
} from "@lifesmart-financial-literacy/auth-client";
import { css } from "./styles.js";

type Child = Node | string | null | false | undefined;
type Props = Record<string, string | boolean | ((event: Event) => void) | undefined>;

/** Builds elements without innerHTML, so names from the server can never become markup. */
function h(tag: string, props: Props = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === "function") el.addEventListener(key, value);
    else if (value === true) el.setAttribute(key, "");
    else if (typeof value === "string") el.setAttribute(key, value);
  }
  el.append(...children.filter((c): c is Node | string => Boolean(c)));
  return el;
}

/** Rendering on a server has no HTMLElement. Importing must still work there. */
const Base = (globalThis.HTMLElement ?? class {}) as typeof HTMLElement;

const clients = new Map<string, AccountsClient>();
const sessions = new Map<string, Promise<AccountSession | null>>();

abstract class AccountsElement extends Base {
  static observedAttributes = ["accounts", "href", "label", "reason", "name", "return-to"];
  private root?: ShadowRoot;

  connectedCallback() {
    if (!this.root) {
      this.root = this.attachShadow({ mode: "open" });
      // A constructed sheet is allowed by a strict style-src. A <style> element is not.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      this.root.adoptedStyleSheets = [sheet];
    }
    this.draw();
  }
  attributeChangedCallback() {
    if (this.root) this.draw();
  }

  protected get client(): AccountsClient {
    const where = this.getAttribute("accounts") || "production";
    let client = clients.get(where);
    if (!client) clients.set(where, (client = createAccountsClient({ accountsUrl: where })));
    return client;
  }
  /** Asked once per page, however many of these elements there are. */
  protected session(): Promise<AccountSession | null> {
    const { client } = this;
    let session = sessions.get(client.accountsUrl);
    if (!session) {
      session = client.getSession();
      sessions.set(client.accountsUrl, session);
      session.catch(() => sessions.delete(client.accountsUrl));
    }
    return session;
  }
  protected get here(): string {
    return this.getAttribute("return-to") || location.href;
  }
  protected show(...children: Child[]) {
    this.root!.replaceChildren(...children.filter((c): c is Node | string => Boolean(c)));
  }
  /** `href` is for apps with their own OIDC sign-in route. */
  protected signInButton(label = "Continue with LifeSmart") {
    const href = this.getAttribute("href") || this.client.signInUrl(this.here);
    return h("a", { class: "button", part: "button", href }, h("span", { class: "mark" }), label);
  }
  protected abstract draw(): void;
}

/** `<lifesmart-sign-in>`: the "Continue with LifeSmart" button. */
export class SignInElement extends AccountsElement {
  protected draw() {
    this.show(this.signInButton(this.getAttribute("label") || undefined));
  }
}

/**
 * `<lifesmart-account>`: the sign-in button, or the person's menu once they are signed in, with
 * their organisations when they have several.
 *
 * `lifesmart-session` fires with the session (or null) as `detail`. `lifesmart-organisation`
 * fires after a switch, before the page reloads. Cancel it to update the page yourself.
 */
export class AccountElement extends AccountsElement {
  private away?: AbortController;
  private turn = 0;

  override connectedCallback() {
    super.connectedCallback();
    this.away = new AbortController();
    const { signal } = this.away;
    const close = () => this.menu?.removeAttribute("open");
    document.addEventListener("click", (e) => !e.composedPath().includes(this) && close(), {
      signal,
    });
    this.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || !this.menu?.open) return;
        close();
        this.menu.querySelector("summary")!.focus();
      },
      { signal },
    );
  }
  disconnectedCallback() {
    this.away?.abort();
  }
  private get menu() {
    return this.shadowRoot?.querySelector("details");
  }

  protected draw() {
    const turn = ++this.turn;
    this.show(h("div", { class: "skeleton", role: "status", "aria-label": "Checking sign-in" }));
    void this.session()
      // Accounts cannot be reached. The button still takes them somewhere useful.
      .catch(() => null)
      .then((session) => {
        if (turn !== this.turn || !this.isConnected) return;
        this.show(session ? this.menuFor(session) : this.signInButton("Sign in"));
        this.dispatchEvent(new CustomEvent("lifesmart-session", { detail: session }));
      });
  }

  private menuFor(session: AccountSession) {
    const { user, org, organisations = [] } = session;
    const name = user.name || user.email;
    const { accountsUrl } = this.client;
    const link = (path: string, label: string) =>
      h("a", { class: "item", href: `${accountsUrl}${path}` }, label);
    return h(
      "details",
      {},
      h(
        "summary",
        { "aria-label": `Account menu for ${name}` },
        user.image
          ? h("img", { class: "face", src: user.image, alt: "", referrerpolicy: "no-referrer" })
          : h(
              "span",
              { class: "face", "aria-hidden": "true" },
              name.trim().charAt(0).toUpperCase(),
            ),
      ),
      h(
        "div",
        { class: "panel", part: "menu" },
        h(
          "div",
          { class: "who" },
          h("strong", {}, name),
          h("span", { class: "muted" }, user.email),
          org && h("span", { class: "muted" }, org.support ? `Helping ${org.name}` : org.name),
        ),
        organisations.length > 1 && this.switcher(organisations, org?.id),
        h(
          "div",
          { class: "group" },
          link("/", "Your account"),
          link("/apps", "Your apps"),
          h("a", { class: "item", href: this.client.signOutUrl(this.here) }, "Sign out"),
        ),
      ),
    );
  }

  private switcher(organisations: NonNullable<AccountSession["organisations"]>, now?: string) {
    const problem = h("p", { class: "problem", role: "alert", hidden: true });
    const buttons = organisations.map((org) =>
      h(
        "button",
        {
          class: "item",
          type: "button",
          "aria-current": org.id === now ? "true" : undefined,
          click: () => void (org.id === now ? null : this.switchTo(org.id, buttons, problem)),
        },
        org.name,
        org.id === now && h("span", { "aria-hidden": "true" }, "\u2713"),
      ),
    );
    return h(
      "div",
      { class: "group", role: "group", "aria-label": "Switch organisation" },
      h("p", { class: "muted" }, "Switch organisation"),
      ...buttons,
      problem,
    );
  }

  private async switchTo(id: string, buttons: HTMLElement[], problem: HTMLElement) {
    const busy = (on: boolean) => buttons.forEach((b) => b.toggleAttribute("disabled", on));
    busy(true);
    problem.hidden = true;
    try {
      await this.client.setOrganisation(id);
    } catch {
      busy(false);
      problem.textContent = "That did not work. Please try again.";
      problem.hidden = false;
      return;
    }
    sessions.delete(this.client.accountsUrl);
    const event = new CustomEvent("lifesmart-organisation", { detail: { id }, cancelable: true });
    if (this.dispatchEvent(event)) location.reload();
    else this.draw();
  }
}

/** `<lifesmart-no-access reason="no-tool" name="Net Worth Tool">`: a whole-page message. */
export class NoAccessElement extends AccountsElement {
  protected draw() {
    const name = this.getAttribute("name") || "this app";
    const { accountsUrl } = this.client;
    const reason = this.getAttribute("reason");
    const [title, text, main] =
      reason === "sign-in"
        ? [`Sign in to open ${name}`, "Use your LifeSmart account.", this.signInButton()]
        : reason === "no-tool"
          ? [
              `Your organisation does not have ${name} yet`,
              "You can ask for it from your apps page. We will let you know when it is ready.",
              h("a", { class: "button", href: `${accountsUrl}/apps` }, "Go to your apps"),
            ]
          : [
              `You cannot open ${name}`,
              "Your account does not have access. If you need it, ask whoever looks after LifeSmart where you work.",
              h("a", { class: "button", href: `${accountsUrl}/apps` }, "Go to your apps"),
            ];
    const other =
      reason !== "sign-in" &&
      h(
        "a",
        { class: "button quiet", href: this.client.signOutUrl(this.client.signInUrl(this.here)) },
        "Use a different account",
      );
    this.show(
      h(
        "section",
        { class: "card", part: "card", "aria-label": title },
        h("h1", {}, title),
        h("p", {}, text),
        h("div", { class: "actions" }, main, other),
      ),
    );
  }
}

if (globalThis.customElements) {
  for (const [tag, element] of [
    ["lifesmart-sign-in", SignInElement],
    ["lifesmart-account", AccountElement],
    ["lifesmart-no-access", NoAccessElement],
  ] as const) {
    if (!customElements.get(tag)) customElements.define(tag, element);
  }
}
