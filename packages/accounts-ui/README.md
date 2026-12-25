# @lifesmart-financial-literacy/accounts-ui

The LifeSmart sign-in button, account menu, organisation switcher and no-access page, as web components. Import it once, in the browser, and use the elements anywhere: plain HTML, React, Vue.

```js
import "@lifesmart-financial-literacy/accounts-ui";
```

```html
<lifesmart-account></lifesmart-account>
<lifesmart-sign-in></lifesmart-sign-in>
<lifesmart-no-access reason="no-tool" name="Net Worth Tool"></lifesmart-no-access>
```

| Element                 | What it is                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `<lifesmart-account>`   | A sign-in button, or the person's menu once signed in, with their organisations if they have several |
| `<lifesmart-sign-in>`   | The "Continue with LifeSmart" button                                                                 |
| `<lifesmart-no-access>` | A page for someone who cannot open the app. `reason` is `sign-in`, `no-tool` or `not-allowed`        |

| Attribute   | On        |                                                           |
| ----------- | --------- | --------------------------------------------------------- |
| `accounts`  | all       | `production` (the default), `staging` or an address       |
| `href`      | all       | Your own sign-in route, for apps that use OpenID Connect  |
| `return-to` | all       | Where to come back to. This page unless you say otherwise |
| `label`     | sign-in   | Other words for the button                                |
| `name`      | no-access | Your app's name                                           |
| `align`     | account   | `start` when the menu is on the left of the page          |

`<lifesmart-account>` fires `lifesmart-session` with the session, or null, as `detail`, and `lifesmart-organisation` after a switch. The page then reloads. Call `preventDefault()` to update it yourself.

The account menu needs the shared cookie, so it is for sites on `lifesmartfinance.com`. The other two work anywhere.

They use your page's `--ls-*` tokens when it has them, so they follow your theme, and LifeSmart's own values when it does not. They work under a strict content security policy. For anything else, style `::part(button)`, `::part(menu)` and `::part(card)`.
