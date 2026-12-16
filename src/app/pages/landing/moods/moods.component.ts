import { Component } from '@angular/core';

// Your event / 03: three staggered event moods, the first one featured.
@Component({
  selector: 'app-moods',
  templateUrl: './moods.component.html',
  styleUrl: './moods.component.css',
})
export class MoodsComponent {
  readonly moods = [
    { image: 'mood-kids', title: "Kids' party", text: 'A castle to bounce in, shade for the grown-ups, cold drinks for everyone.' },
    { image: 'mood-wedding', title: 'Wedding', text: 'A stretch tent, tables and chairs, decor and a staffed bar.' },
    { image: 'mood-corporate', title: 'Corporate day', text: 'Shade, seating and power for the whole team.' },
  ];
}
