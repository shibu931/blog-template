import { plainTextToDocument } from "@/editor/document";
import type { PageContent } from "./shared";
import type { StarterPage } from "./schemas";

/**
 * Starting points for common pages, created as drafts. The texts are templates: bracketed
 * parts are for the site owner to replace. The privacy policy describes what this software
 * actually stores, but it is not legal advice, so it is flagged for review before publishing.
 */
const ABOUT = `Replace this text with a few sentences about the site: what you write about, who it is for, and why it exists.

## Who writes here

[Introduce yourself or the team. A photo or a short story about how the site started helps readers trust you.]

## Get in touch

Questions, corrections or ideas are welcome on the contact page.`;

const CONTACT = `Have a question, a correction or an idea for a story? Send a message with the form below and we will get back to you by email.

[Optional: say how quickly you usually reply, and what you cannot help with.]`;

const PRIVACY = `Last updated: [date]

This policy explains what [site name] ("we") collects when you use this site, why, and what you can do about it. [Have this text checked by someone qualified for the places where your readers live before you publish it.]

## Who is responsible

[Your name or organisation, postal address and an email address for privacy questions.]

## Reading the site

We keep simple visit statistics on our own servers: the page viewed, the site that linked to it, the type of device and browser, and the country derived from the connection. We do not use third-party advertising or tracking services for this. Detailed visit records are deleted after 180 days; only daily totals are kept.

## Accounts

If you create an account we store your username, display name, email address and a securely hashed password. We use your email address to run your account, for example to reset your password.

## Comments, likes and bookmarks

Comments you post are shown publicly with your display name. Likes, bookmarks and the authors you follow are stored with your account.

## Contact form

When you use the contact form we store your name, email address and message so we can reply, together with a one-way hashed form of your network address to stop abuse. [Say how long you keep messages, for example: we delete messages after one year.]

## Cookies

We use a cookie to keep you signed in and, if you close the announcement bar, a cookie that remembers that for a year. The visit statistics use your browser's session storage, which is cleared when you close the tab.

## Your rights

You can ask to see, correct or delete the personal data we hold about you by contacting [email address]. [Add the rights and the supervisory authority that apply where your readers live.]

## Changes

We will update this page when our practices change and change the date at the top.`;

const TEXT: Record<StarterPage, { title: string; text: string; contactForm: boolean; description: string }> = {
  about: {
    title: "About",
    text: ABOUT,
    contactForm: false,
    description: "Who we are and what this site is about.",
  },
  contact: {
    title: "Contact",
    text: CONTACT,
    contactForm: true,
    description: "Send us a message.",
  },
  privacy: {
    title: "Privacy policy",
    text: PRIVACY,
    contactForm: false,
    description: "What this site collects and how it is used.",
  },
};

export function starterContent(kind: StarterPage): PageContent {
  const t = TEXT[kind];
  return {
    title: t.title,
    body: plainTextToDocument(t.text),
    layout: "standard",
    contactForm: t.contactForm,
    seoTitle: "",
    seoDescription: t.description,
    noindex: false,
  };
}
