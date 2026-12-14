import { Component } from '@angular/core';

// Content — db/schema/content.ts (section_key, value, locale). Landing
// page text/images managed by Content Writer (also editable by Admin).
interface ContentRow {
  sectionKey: string;
  lastEdited: string;
}

@Component({
  selector: 'app-admin-content',
  imports: [],
  templateUrl: './content.component.html',
  styleUrl: './content.component.css',
})
export class ContentComponent {
  readonly contentBlocks: ContentRow[] = [
    { sectionKey: 'hero_heading', lastEdited: '2026-12-01' },
    { sectionKey: 'delivery_zone_blurb', lastEdited: '2026-11-18' },
    { sectionKey: 'catalog_showcase_intro', lastEdited: '2026-10-30' },
  ];
}
