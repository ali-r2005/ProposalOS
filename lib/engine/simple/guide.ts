/** How to write a single-file template, given to Claude by the connector
 *  (`get_template_guide`). Keep it in step with definition.ts and check.ts. */
export const TEMPLATE_GUIDE = `# How to make a ProposalOS template

The person you are helping is not technical. Never show them YAML, HTML or field names.
1. Ask, in one short message: what the proposal is for, which slides they want in order, and which languages. Skip what they already said. If they attach a design (picture or PDF), follow its layout.
2. Tell them the slide list in plain words, with where each piece of information comes from: the CRM deal, Claude, or fixed text. Wait for their OK.
3. Write the template and call save_template. If it reports problems, fix them yourself and save again. To change a template, read it with get_template_source first and pass its versionInUse as basedOnVersion.
4. Call preview_template and look at every slide: text cut off, overlapping or too small, empty areas, poor contrast. Fix and save until it looks professional. Then give them the test link.

## The format
One YAML document:

name: Séminaire simple
description: One sentence
languages: [fr]                 # default first, e.g. [fr, en]
brand: team-building            # one of the brands listed below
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
        <h1 class="absolute text-[72px] font-bold text-[var(--brand-navy)]" style="left: 100px; top: 120px; width: 1100px; font-family: var(--font-heading);">{{t.title}} {{[client-name]}}</h1>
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
  - { use: contact-details }    # a ready-made slide of the brand

## Where a value comes from
- \`from: <name>\`: the CRM deal. Use only the names listed below. Prefer this.
- \`claude: <instructions>\`: written by Claude for each proposal when the CRM has nothing. Say the tone and the maximum length.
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
- Colours only from the brand: text-[var(--brand-navy)], bg-[var(--color-surface)]. No hex colours, <style>, <script>, <link> or onclick.
- Icons: <i class="ti ti-map-pin"></i> (Tabler icons). Pictures of the brand: assets/<file>, from the list below.
- A photo may be missing: {{#if photo}}<img src="{{photo}}" alt="" class="… object-cover">{{/if}}, with a design that still works without it.
- Keep 80px free at the edges. Body text 24px or more, titles 56px or more. Give each text block a width, and room for a text twice as long as the sample.
- Look at the brand's ready-made slides below and match their style.
`;
