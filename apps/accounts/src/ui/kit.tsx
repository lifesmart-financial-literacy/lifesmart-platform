import { t } from "../i18n";
import type { Child, PropsWithChildren } from "hono/jsx";
import { initialsFromName } from "../staff";
import { exactTimeUk, relativeTimeUk } from "../labels";
import type { IconName } from "./icons";
import { GoogleMark, Icon, MicrosoftMark } from "./icons";

export type Tone = "ok" | "warn" | "danger" | "info" | "neutral";
type Attrs = Record<string, string | number | boolean | undefined>;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

// ---- Actions

export type ButtonProps = PropsWithChildren<{
  variant?: "default" | "primary" | "danger" | "danger-solid" | "quiet";
  size?: "sm" | "lg";
  icon?: IconName | "google" | "microsoft";
  block?: boolean;
  /** Present: a link that looks like a button. Absent: a real button. */
  href?: string;
  type?: "button" | "submit";
  /** Id of a dialog this opens. */
  opens?: string;
  disabled?: boolean;
  /** Accessible name when the visible label alone is ambiguous ("Remove", ten times over). */
  label?: string;
  attrs?: Attrs;
}>;

export function Button(props: ButtonProps) {
  const { variant = "default", size, icon, block, href, type = "button", opens, label } = props;
  const className = cx(
    "btn",
    variant !== "default" && `btn-${variant}`,
    size && `btn-${size}`,
    block && "btn-block",
  );
  const inner = (
    <>
      {icon === "google" ? (
        <GoogleMark />
      ) : icon === "microsoft" ? (
        <MicrosoftMark />
      ) : icon ? (
        <Icon name={icon} />
      ) : null}
      <span class="btn-label">{props.children}</span>
    </>
  );
  if (href) {
    return (
      <a class={className} href={href} aria-label={label} {...props.attrs}>
        {inner}
      </a>
    );
  }
  return (
    <button
      class={className}
      type={type}
      data-open={opens}
      disabled={props.disabled}
      aria-label={label}
      {...props.attrs}
    >
      {inner}
    </button>
  );
}

export function IconButton(props: {
  icon: IconName;
  label: string;
  opens?: string;
  class?: string;
  attrs?: Attrs;
}) {
  return (
    <button
      class={cx("btn btn-icon btn-quiet", props.class)}
      type="button"
      aria-label={props.label}
      data-tooltip={props.label}
      data-open={props.opens}
      {...props.attrs}
    >
      <Icon name={props.icon} />
    </button>
  );
}

/**
 * A form or button that calls one of this site's JSON endpoints. client/actions.ts does the
 * sending, shows field errors, and refreshes the page content from the server when it worked.
 */
export type ActionProps = {
  /** POST target. */
  action: string;
  method?: "POST" | "PATCH" | "DELETE";
  /** Toast after success. */
  done?: string;
  /** Ask first. The title is the question; the button repeats the verb. */
  confirm?: { title: string; body: string; button: string; danger?: boolean };
  /** Go here afterwards instead of refreshing in place. */
  next?: string;
  /** Fixed values sent with (or instead of) the form's own fields. */
  payload?: Record<string, unknown>;
};

export function actionAttrs(a: ActionProps): Attrs {
  return {
    "data-action": a.action,
    "data-method": a.method,
    "data-done": a.done,
    "data-next": a.next,
    "data-payload": a.payload ? JSON.stringify(a.payload) : undefined,
    "data-confirm": a.confirm?.title,
    "data-confirm-body": a.confirm?.body,
    "data-confirm-button": a.confirm?.button,
    "data-confirm-danger": a.confirm?.danger ? "true" : undefined,
  };
}

export function ActionButton(props: ButtonProps & ActionProps) {
  return <Button {...props} attrs={{ ...actionAttrs(props), ...props.attrs }} />;
}

export function Form(
  props: PropsWithChildren<ActionProps & { id?: string; attrs?: Attrs; guard?: boolean }>,
) {
  return (
    <form
      class="form"
      id={props.id}
      method="post"
      novalidate
      data-guard={props.guard ? "true" : undefined}
      {...actionAttrs(props)}
      {...props.attrs}
    >
      <FormError />
      {props.children}
    </form>
  );
}

/** Where a form's own failure is announced. Field problems go beside the field. */
export function FormError() {
  return (
    <div class="note note-danger" role="alert" data-form-error hidden>
      <Icon name="alert" />
      <div />
    </div>
  );
}

// ---- Fields

export interface FieldProps {
  name: string;
  label: string;
  type?: string;
  value?: string | number | null;
  hint?: Child;
  error?: string;
  optional?: boolean;
  required?: boolean;
  readonly?: boolean;
  disabled?: boolean;
  placeholder?: string;
  autocomplete?: string;
  inputmode?: string;
  maxlength?: number;
  /** Two of the same field on one page need different ids. */
  id?: string;
  class?: string;
  attrs?: Attrs;
}

function describe(id: string, props: { hint?: Child }) {
  return cx(props.hint ? `${id}-hint` : null, `${id}-error`);
}

function FieldFrame(props: PropsWithChildren<FieldProps & { fieldId: string }>) {
  const { fieldId } = props;
  return (
    <div class={cx("field", props.class)} data-field={props.name}>
      <label for={fieldId}>
        {props.label}
        {props.optional ? <span class="optional"> {t("(optional)")}</span> : null}
      </label>
      {props.children}
      {props.hint ? (
        <p class="hint" id={`${fieldId}-hint`}>
          {props.hint}
        </p>
      ) : null}
      <p class="field-error" id={`${fieldId}-error`} hidden={!props.error}>
        {props.error}
      </p>
    </div>
  );
}

export function Field(props: FieldProps) {
  const id = props.id ?? `f-${props.name}`;
  const type = props.type ?? "text";
  const input = (
    <input
      class="input"
      id={id}
      name={props.name}
      type={type}
      value={props.value ?? undefined}
      required={props.required}
      readonly={props.readonly}
      disabled={props.disabled}
      placeholder={props.placeholder}
      autocomplete={props.autocomplete}
      inputmode={props.inputmode as "email" | undefined}
      autocapitalize={type === "email" ? "off" : undefined}
      spellcheck={type === "email" || type === "password" ? false : undefined}
      maxlength={props.maxlength ?? (type === "date" || type === "number" ? undefined : 254)}
      aria-invalid={props.error ? "true" : undefined}
      aria-describedby={describe(id, props)}
      {...props.attrs}
    />
  );
  return (
    <FieldFrame {...props} fieldId={id}>
      {type === "password" ? (
        <div class="input-group">
          {input}
          <button
            class="btn btn-quiet"
            type="button"
            data-reveal={id}
            aria-pressed="false"
            aria-label={t`Show ${props.label.toLowerCase()}`}
          >
            <span class="btn-label">{t("Show")}</span>
          </button>
        </div>
      ) : (
        input
      )}
    </FieldFrame>
  );
}

export function TextArea(props: FieldProps) {
  const id = props.id ?? `f-${props.name}`;
  return (
    <FieldFrame {...props} fieldId={id}>
      <textarea
        class="input"
        id={id}
        name={props.name}
        required={props.required}
        maxlength={props.maxlength ?? 2000}
        placeholder={props.placeholder}
        aria-describedby={describe(id, props)}
        {...props.attrs}
      >
        {props.value ?? ""}
      </textarea>
    </FieldFrame>
  );
}

export type Option = { value: string; label: string; disabled?: boolean };

export function Select(props: FieldProps & { options: readonly Option[] }) {
  const id = props.id ?? `f-${props.name}`;
  return (
    <FieldFrame {...props} fieldId={id}>
      <select
        class="input"
        id={id}
        name={props.name}
        required={props.required}
        disabled={props.disabled}
        aria-describedby={describe(id, props)}
        {...props.attrs}
      >
        {props.options.map((o) => (
          <option
            value={o.value}
            selected={String(props.value ?? "") === o.value}
            disabled={o.disabled}
          >
            {o.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

export function Checkbox(props: {
  name: string;
  label: Child;
  hint?: Child;
  checked?: boolean;
  disabled?: boolean;
  value?: string;
  /** Sent as a list even when only one is ticked. */
  list?: boolean;
  attrs?: Attrs;
}) {
  return (
    <label class="check">
      <input
        type="checkbox"
        name={props.name}
        value={props.value}
        checked={props.checked}
        disabled={props.disabled}
        data-list={props.list ? "true" : undefined}
        {...props.attrs}
      />
      <span>
        {props.label}
        {props.hint ? <small>{props.hint}</small> : null}
      </span>
    </label>
  );
}

export function Switch(props: {
  name: string;
  label: Child;
  hint?: Child;
  checked?: boolean;
  value?: string;
  attrs?: Attrs;
}) {
  return (
    <label class="switch">
      <input
        type="checkbox"
        role="switch"
        name={props.name}
        value={props.value}
        checked={props.checked}
        {...props.attrs}
      />
      <span class="switch-track" aria-hidden="true" />
      <span class="switch-copy">
        {props.label}
        {props.hint ? <small>{props.hint}</small> : null}
      </span>
    </label>
  );
}

export function Choices(props: {
  name: string;
  legend: string;
  /** For screen readers only, when the card's title already says it. */
  quietLegend?: boolean;
  value: string;
  hint?: string;
  options: readonly Option[];
}) {
  return (
    <fieldset class="field" data-field={props.name}>
      <legend class={props.quietLegend ? "sr-only" : undefined}>{props.legend}</legend>
      <div class="choices">
        {props.options.map((o) => (
          <label class="choice">
            <input
              type="radio"
              name={props.name}
              value={o.value}
              checked={o.value === props.value}
              disabled={o.disabled}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {props.hint ? <p class="hint">{props.hint}</p> : null}
      <p class="field-error" hidden />
    </fieldset>
  );
}

/** A native colour wheel for one accent, beside the chosen hex or its default name. */
export function ColourField(props: {
  name: string;
  label: string;
  value: string | null;
  /** A valid colour for the wheel when none is chosen yet. */
  fallback: string;
  /** Shown beside the wheel instead of a hex value when none is chosen. */
  defaultLabel: string;
  hint?: Child;
}) {
  const id = `f-${props.name}`;
  return (
    <div class="field" data-field={props.name}>
      <label for={id}>{props.label}</label>
      <div class="colour-picker">
        <input
          class="input"
          id={id}
          name={props.name}
          type="color"
          value={props.value ?? props.fallback}
          aria-describedby={cx(props.hint ? `${id}-hint` : null, `${id}-error`)}
        />
        <code>{props.value ?? props.defaultLabel}</code>
      </div>
      {props.hint ? (
        <p class="hint" id={`${id}-hint`}>
          {props.hint}
        </p>
      ) : null}
      <p class="field-error" id={`${id}-error`} hidden />
    </div>
  );
}

// ---- Surfaces

export function Card(
  props: PropsWithChildren<{
    title?: Child;
    text?: Child;
    /** Shown opposite the title: a badge or the card's main action. */
    aside?: Child;
    flush?: boolean;
    danger?: boolean;
    id?: string;
    level?: 2 | 3;
  }>,
) {
  const Heading = props.level === 3 ? "h3" : "h2";
  return (
    <section
      class={cx("card", props.flush && "card-flush", props.danger && "card-danger")}
      id={props.id}
      aria-labelledby={props.id && props.title ? `${props.id}-title` : undefined}
    >
      {props.title ? (
        <div class="card-head">
          <div>
            <Heading id={props.id ? `${props.id}-title` : undefined}>{props.title}</Heading>
            {props.text ? <p>{props.text}</p> : null}
          </div>
          {props.aside}
        </div>
      ) : null}
      {props.children}
    </section>
  );
}

export function Badge(props: PropsWithChildren<{ tone?: Tone }>) {
  const tone = props.tone ?? "neutral";
  return <span class={cx("badge", tone !== "neutral" && `badge-${tone}`)}>{props.children}</span>;
}

const NOTE_ICON: Record<Tone, IconName> = {
  ok: "check",
  warn: "alert",
  danger: "alert",
  info: "info",
  neutral: "info",
};

export function Note(
  props: PropsWithChildren<{ tone?: Tone; icon?: IconName; role?: "status" | "alert" }>,
) {
  const tone = props.tone ?? "info";
  return (
    <div class={cx("note", `note-${tone}`)} role={props.role}>
      <Icon name={props.icon ?? NOTE_ICON[tone]} />
      <div>{props.children}</div>
    </div>
  );
}

/** Nothing here, something failed, or offline: always says why and what to do next. */
export function EmptyState(
  props: PropsWithChildren<{ icon?: IconName; title: string; text?: Child }>,
) {
  return (
    <div class="empty">
      <Icon name={props.icon ?? "list"} />
      <h3>{props.title}</h3>
      {props.text ? <p>{props.text}</p> : null}
      {props.children ? <div class="cluster">{props.children}</div> : null}
    </div>
  );
}

export function ErrorState(props: { title?: string; text?: string; retry?: string }) {
  return (
    <EmptyState
      icon="alert"
      title={props.title ?? t("This did not load")}
      text={props.text ?? t("Something went wrong at our end. Your data is safe.")}
    >
      <Button href={props.retry ?? ""}>{t("Try again")}</Button>
    </EmptyState>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div class="stack stack-sm" aria-hidden="true">
      {Array.from({ length: rows }, () => (
        <span class="skeleton" />
      ))}
    </div>
  );
}

export function Avatar(props: {
  name?: string | null;
  email?: string | null;
  image?: string | null;
  size?: "sm" | "lg";
  square?: boolean;
}) {
  return (
    <span
      class={cx("avatar", props.size && `avatar-${props.size}`, props.square && "avatar-square")}
      aria-hidden="true"
    >
      {props.image ? (
        <img src={props.image} alt="" loading="lazy" />
      ) : (
        initialsFromName(props.name, props.email)
      )}
    </span>
  );
}

/** Relative for scanning, exact on hover and for assistive tech. */
/** How long ago. `inline` is for the middle of a sentence: "Last active just now". */
export function Time({ at, inline }: { at: string | Date | null | undefined; inline?: boolean }) {
  // Only words are affected, because a date starts with a number.
  const cased = (text: string) => (inline ? text.charAt(0).toLowerCase() + text.slice(1) : text);
  if (!at) return <span class="muted">{cased(t("Never"))}</span>;
  const iso = typeof at === "string" ? at : at.toISOString();
  return (
    <time datetime={iso} title={exactTimeUk(iso)}>
      {cased(relativeTimeUk(iso))}
    </time>
  );
}

export function Row(
  props: PropsWithChildren<{
    icon?: IconName;
    tone?: Tone;
    lead?: Child;
    title: Child;
    text?: Child;
    href?: string;
    wrap?: boolean;
  }>,
) {
  const inner = (
    <>
      {props.lead}
      {props.icon ? <Icon name={props.icon} class={props.tone && `state-${props.tone}`} /> : null}
      <span class="row-main">
        <span class="strong">{props.title}</span>
        {props.text ? <small>{props.text}</small> : null}
      </span>
      {props.children ? <span class="row-end">{props.children}</span> : null}
      {props.href ? <Icon name="chevron" /> : null}
    </>
  );
  const className = cx("row", props.wrap && "row-wrap");
  return (
    <li>
      {props.href ? (
        <a class={className} href={props.href}>
          {inner}
        </a>
      ) : (
        <div class={className}>{inner}</div>
      )}
    </li>
  );
}

/** `stack` puts long answers under their names on a phone. */
export function Facts({ items, stack }: { items: [string, Child][]; stack?: boolean }) {
  return (
    <dl class={stack ? "facts facts-stack" : "facts"}>
      {items.map(([term, value]) => (
        <>
          <dt>{term}</dt>
          <dd>{value ?? <span class="muted">{t("Not set")}</span>}</dd>
        </>
      ))}
    </dl>
  );
}

export function Stats(props: { items: { label: string; value: Child; href?: string }[] }) {
  return (
    <div class="stats">
      {props.items.map((s) => {
        const inner = (
          <>
            <span class="stat-label">{s.label}</span>
            <span class="stat-value">{s.value}</span>
          </>
        );
        return s.href ? (
          <a class="stat" href={s.href}>
            {inner}
          </a>
        ) : (
          <div class="stat">{inner}</div>
        );
      })}
    </div>
  );
}

export function CopyText({ value, label }: { value: string; label: string }) {
  return (
    <div class="copy">
      <code>{value}</code>
      <button class="btn btn-sm" type="button" data-copy={value} aria-label={t`Copy ${label}`}>
        <span class="btn-label">{t("Copy")}</span>
      </button>
    </div>
  );
}

export function Tabs(props: {
  label: string;
  items: { href: string; label: string; current: boolean }[];
}) {
  return (
    <nav class="tabs" aria-label={props.label}>
      {props.items.map((t) => (
        <a href={t.href} aria-current={t.current ? "page" : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}

// ---- Overlays

export function Dialog(
  props: PropsWithChildren<{ id: string; title: string; text?: Child; wide?: boolean }>,
) {
  return (
    <dialog
      class={cx("dialog", props.wide && "dialog-wide")}
      id={props.id}
      aria-labelledby={`${props.id}-title`}
      aria-describedby={props.text ? `${props.id}-text` : undefined}
    >
      <div class="dialog-head">
        <h2 id={`${props.id}-title`}>{props.title}</h2>
        <button class="btn btn-icon btn-quiet" type="button" data-close aria-label={t("Close")}>
          <Icon name="close" />
        </button>
      </div>
      <div class="dialog-body">
        {props.text ? <p id={`${props.id}-text`}>{props.text}</p> : null}
        {props.children}
      </div>
    </dialog>
  );
}

export function Menu(props: PropsWithChildren<{ label: string }>) {
  return (
    <details class="menu" data-menu>
      <summary class="btn btn-icon btn-quiet" aria-label={props.label} data-tooltip={props.label}>
        <Icon name="more" />
      </summary>
      <div class="menu-items">{props.children}</div>
    </details>
  );
}

export function MenuItem(
  props: PropsWithChildren<{
    icon: IconName;
    href?: string;
    opens?: string;
    danger?: boolean;
    attrs?: Attrs;
  }> &
    Partial<ActionProps>,
) {
  const className = cx("menu-item", props.danger && "menu-item-danger");
  if (props.href) {
    return (
      <a class={className} href={props.href}>
        <Icon name={props.icon} />
        {props.children}
      </a>
    );
  }
  return (
    <button
      class={className}
      type="button"
      data-open={props.opens}
      {...(props.action ? actionAttrs({ ...props, action: props.action }) : {})}
      {...props.attrs}
    >
      <Icon name={props.icon} />
      {props.children}
    </button>
  );
}

// ---- Tables

export interface Column<T> {
  key: string;
  label: string;
  /** Present: the header sorts by this value of `sort`. */
  sort?: string;
  end?: boolean;
  render: (row: T) => Child;
}

/** Keeps the page's other filters while changing some of them. */
export function withParams(url: URL, changes: Record<string, string | null | undefined>): string {
  const next = new URLSearchParams(url.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) next.set(key, value);
    else next.delete(key);
  }
  const query = next.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}

export function DataTable<T>(props: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  url: URL;
  /** Value of ?sort= in force, e.g. "name" or "-name" for descending. */
  sort?: string;
  /** Present: a tick box per row, for the bulk bar. */
  select?: (row: T) => { value: string; label: string } | null;
  empty: Child;
}) {
  if (!props.rows.length) return <>{props.empty}</>;
  return (
    <div class="table-wrap">
      <table class="table">
        <caption class="sr-only">{props.caption}</caption>
        <thead>
          <tr>
            {props.select ? (
              <th class="col-check" scope="col">
                <input
                  type="checkbox"
                  data-select-all
                  aria-label={t("Select everyone on this page")}
                />
              </th>
            ) : null}
            {props.columns.map((col) => {
              if (!col.sort) {
                return (
                  <th scope="col" class={col.end ? "col-end" : undefined}>
                    {col.label}
                  </th>
                );
              }
              const up = props.sort === col.sort;
              const down = props.sort === `-${col.sort}`;
              return (
                <th scope="col" aria-sort={up ? "ascending" : down ? "descending" : undefined}>
                  <a
                    href={withParams(props.url, {
                      sort: up ? `-${col.sort}` : col.sort,
                      offset: null,
                      cursor: null,
                    })}
                  >
                    {col.label}
                    {up ? <Icon name="up" /> : down ? <Icon name="down" /> : null}
                  </a>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row) => {
            const pick = props.select?.(row);
            return (
              <tr>
                {props.select ? (
                  <td class="col-check">
                    {pick ? (
                      <input
                        type="checkbox"
                        data-select={pick.value}
                        aria-label={t`Select ${pick.label}`}
                      />
                    ) : null}
                  </td>
                ) : null}
                {props.columns.map((col, i) => (
                  <td
                    class={col.end ? "col-end" : undefined}
                    data-label={i === 0 || !col.label ? undefined : col.label}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Person(props: {
  name?: string | null;
  email?: string | null;
  image?: string | null;
  href?: string;
}) {
  const title = props.name || props.email || t("Unknown");
  return (
    <span class="person">
      <Avatar name={props.name} email={props.email} image={props.image} size="sm" />
      <span>
        {props.href ? <a href={props.href}>{title}</a> : <strong>{title}</strong>}
        {props.name && props.email ? <small>{props.email}</small> : null}
      </span>
    </span>
  );
}

export function Pager(props: { summary: string; previous?: string | null; next?: string | null }) {
  return (
    <nav class="pager" aria-label={t("Pages")}>
      <span role="status">{props.summary}</span>
      <span class="cluster">
        {props.previous ? (
          <Button size="sm" href={props.previous}>
            {t("Previous")}
          </Button>
        ) : null}
        {props.next ? (
          <Button size="sm" href={props.next}>
            {t("Next")}
          </Button>
        ) : null}
      </span>
    </nav>
  );
}
