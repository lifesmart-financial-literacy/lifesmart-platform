import { api, messageFor } from "./api";
import { modal } from "./dialogs";
import { h } from "./dom";
import { passkeysSupported, usePasskey, wasCancelled } from "./webauthn";

type Methods = { password: boolean; totp: boolean; passkey: boolean; email: boolean };

/** "Confirm it's you" before something sensitive. True when the server accepted the proof. */
export async function stepUp(): Promise<boolean> {
  const { ok, data } = await api<{ methods: Methods }>("/api/me/step-up");
  if (!ok) return false;
  const { methods } = data;
  const value = await modal("Confirm it is you", (close) => {
    const error = h("p", { class: "field-error", role: "alert", hidden: true });
    const fail = (message: string) => {
      error.textContent = message;
      error.hidden = false;
    };
    const parts: (Node | string)[] = [
      h("p", {}, "This change affects who can get into an account, so we check first."),
    ];
    if (methods.passkey && passkeysSupported()) {
      parts.push(
        h(
          "button",
          {
            class: "btn btn-primary btn-lg btn-block",
            type: "button",
            click: async () => {
              try {
                const res = await usePasskey(
                  "/api/me/step-up",
                  { method: "passkey" },
                  { optionsPath: "/api/me/step-up/passkey" },
                );
                if (res.ok) close("yes");
                else fail(messageFor(res));
              } catch (e) {
                if (!wasCancelled(e)) fail("That passkey did not work. Try another way.");
              }
            },
          },
          "Use a passkey",
        ),
      );
    }
    const kind = methods.totp
      ? "totp"
      : methods.password
        ? "password"
        : methods.email
          ? "email"
          : "";
    if (kind) {
      const label = {
        totp: "Code from your authenticator app",
        password: "Your password",
        email: "Code from your email",
      }[kind];
      const input = h("input", {
        class: "input",
        id: "step-up-value",
        name: "value",
        type: kind === "password" ? "password" : "text",
        inputmode: kind === "password" ? undefined : "numeric",
        autocomplete: kind === "password" ? "current-password" : "one-time-code",
        maxlength: "128",
      });
      parts.push(
        h(
          "form",
          {
            class: "form",
            submit: async (event) => {
              event.preventDefault();
              if (!input.value) return fail(`Enter ${label.toLowerCase()}.`);
              const res = await api("/api/me/step-up", {
                body: { method: kind, value: input.value },
              });
              if (res.ok) return close("yes");
              fail(messageFor(res));
              input.select();
            },
          },
          h("div", { class: "field" }, h("label", { for: "step-up-value" }, label), input),
          kind === "email"
            ? h(
                "button",
                {
                  class: "link-btn",
                  type: "button",
                  click: async () => {
                    const res = await api("/api/me/step-up", { body: { method: "send-code" } });
                    if (!res.ok) fail(messageFor(res));
                    else fail("We have emailed you a code. It works for 10 minutes.");
                  },
                },
                "Email me a code",
              )
            : null,
          h(
            "div",
            { class: "form-actions" },
            h("button", { class: "btn btn-primary", type: "submit" }, "Confirm"),
            h("button", { class: "btn", type: "button", click: () => close() }, "Cancel"),
          ),
        ),
      );
    } else {
      parts.push(h("button", { class: "btn", type: "button", click: () => close() }, "Cancel"));
    }
    parts.push(error);
    return parts;
  });
  return value === "yes";
}
