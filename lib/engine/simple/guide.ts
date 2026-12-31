/** How to write a single-file template, given to Claude by the connector
 *  (`get_template_guide`). Keep it in step with definition.ts and check.ts. */
export const TEMPLATE_GUIDE = `# How to make a ProposalOS template

The person you are helping is not technical. Never show them YAML, HTML or field names.
1. Ask, in one short message: what the proposal is for, which slides they want in order, and which languages. Ask which brand: any brand is possible, from a design system, a website, a document or just a few colours. Skip what they already said. If they attach a design (picture or PDF), follow its layout.
2. Tell them the slide list in plain words, with where each piece of information comes from: the CRM deal, Claude, or fixed text. Wait for their OK.
3. Write the template and call save_template. If it reports problems, fix them yourself and save again. To change a template, read it with get_template_source first and pass its versionInUse as basedOnVersion.
4. Call preview_template and look at every slide: text cut off, overlapping or too small, empty areas, poor contrast. Fix and save until it looks professional. Then give them the test link.

## The format
One YAML document:

name: Séminaire simple
description: One sentence
languages: [fr]                 # default first, e.g. [fr, en]
brand:                          # any brand you like, or the name of a ready-made one (see "The brand")
  name: Maison Atlas
  colors: { background: "#faf7f2", surface: "#ffffff", ink: "#1c1c1c", primary: "#1d3557", accent: "#c8963e", on-primary: "#ffffff" }
  fonts: { heading: Playfair Display, body: Inter }
source: crm-deal                # where \`from:\` reads
guide: |                        # optional advice for Claude when it fills this template
  ...
sample: { client-name: EXIA }   # example values, used when previewing without a deal
slides:
  - id: cover                   # lowercase letters, digits and dashes
    form:                       # the values this slide needs (declare each one once, in the whole template)
      title: Client
      fields:
        - { key: client-name, label: Client, from: organization, required: true }
        - { key: photo, label: Photo, type: url }
        - key: welcome
          label: Welcome text
          type: textarea
          claude: Two warm sentences that name the client and the place. Under 300 characters.
    text:                       # fixed text, read as {{t.title}} on this slide only
      title: { fr: Bienvenue, en: Welcome }
    html: |
      <div class="slide relative w-[1920px] h-[1080px] overflow-hidden bg-[var(--color-background)]" style="font-family: var(--font-body);">
        <h1 class="absolute text-[72px] font-bold text-[var(--color-primary)]" style="left: 100px; top: 120px; width: 1100px; font-family: var(--font-heading);">{{t.title}} {{[client-name]}}</h1>
      </div>
  - id: activity
    repeat: activities          # one slide per item of a list field; read {{item.<key>}}
    form:
      fields:
        - key: activities
          label: Activities
          type: record-list
          from: activities
          itemFields:
            - { key: activity-name, label: Name }
            - { key: images, label: Photos, type: image-list }
    html: ...
  - { use: contact-details }    # a ready-made slide, only with a ready-made brand that has it (can also take when:)

## The brand
- You are free to use any colours and any Google Fonts. Write them once under \`brand\`; the names are yours (lowercase, dashes). \`primary\` is then read as var(--color-primary), the fonts as var(--font-heading) and var(--font-body). A value is a hex colour, rgb(…), hsl(…) or a linear-gradient(…), always in quotes (use a gradient with style="background: var(--color-…)").
- In the slides use only those names, never a colour itself, so that changing one line changes every slide. Need another shade? Add it to \`colors\`.
- When the brand's font isn't a Google Font, use the closest one and tell the person.
- Logo and pictures: https links (<img src="https://…">). Never invent a link. Ask the person for the logo's link, or write the brand's name as text.
- The client's logo comes from the CRM: put { key: client-logo, label: Client logo, type: url, from: client-logo } on the cover, unless the person doesn't want it. Many clients have none yet, so show their name instead: {{#if [client-logo]}}<img src="{{[client-logo]}}" alt="" class="object-contain object-left" style="width: 360px; height: 140px;">{{else}}…{{/if}}. Logos come in any colour: place it on a light, plain background.
- "Same brand as template X": copy \`brand\` from get_template_source.
- A ready-made brand (listed below) also has pictures and ready-made slides. Use one only when the person wants that brand, with the variables listed there.

## Where a value comes from
- \`from: <name>\`: the CRM deal. Use only the names listed below. Prefer this.
- \`claude: <instructions>\`: written by Claude for each proposal when the CRM has nothing. Say the tone and the maximum length.
- \`default: <value>\`: what a new proposal starts with (needs a \`source\`).
- Neither: a person types it. Keep these few.
- Never invent prices, contact details or legal text. Ask the person.
- Slides are read by the client. Never show internal information: scores, VIP or suspicious flags, budget estimates, follow-up notes, statuses, tokens, or another person's private contact details.
- Field types: text, textarea, number, url (one picture or link), image-list, select and multi-select (with \`options\`), record-list (with \`itemFields\`).
- \`when: <field>\` leaves a slide out when that field is empty.

## Showing values
- {{name}}; with dashes {{[client-name]}}; in a repeat slide {{item.name}} or {{item.[activity-name]}}.
- {{#if x}}…{{else}}…{{/if}} and {{#each list}}{{this}}{{/each}}. Inside #each, a value of the slide is {{../name}}.
- {{longDate [event-date]}} writes a date in full. {{richText x}} keeps line breaks and **bold**: use it for text written by Claude.
- {{#each (splitParagraphs x)}}, {{#each (splitWords x)}}, {{#each (limit list 3)}}, {{listSize list}}, (isEqual a b), (isLongerThan 400 x), {{add @index 1}}.

## Drawing a slide
- Allowed tags: div, span, p, h1 to h6, ul, ol, li, strong, b, em, i, u, small, sup, sub, br, hr, img, a, table and its parts, simple svg shapes. Allowed attributes: class, style, src, alt, title, href, width, height and those of svg shapes. Always write name="value".
- A {{#if}} or {{#each}} goes around whole elements or inside a quoted value, never around half a tag.
- One root element exactly as above: class "slide relative w-[1920px] h-[1080px] overflow-hidden …".
- Tailwind classes; place blocks with "absolute" and left/top/width/height in pixels in \`style\`.
- Colours by their name: text-[var(--color-primary)], bg-[var(--color-surface)]. No hex colours in slides, <style>, <script>, <link> or onclick.
- Slide number: <span class="after:content-[counter(slide,decimal-leading-zero)]"></span>.
- Icons: <i class="ti ti-map-pin"></i> (Tabler icons). Pictures of a ready-made brand: assets/<file>, from the list below.
- A photo may be missing: {{#if photo}}<img src="{{photo}}" alt="" class="… object-cover">{{/if}}, with a design that still works without it.
- Keep 80px free at the edges. Body text 24px or more, titles 56px or more. Give each text block a width, and room for a text twice as long as the sample.
- Text must be easy to read on its background: check it for every pair of colours you use.
- With a ready-made brand, look at its slides below and match their style.
`;
