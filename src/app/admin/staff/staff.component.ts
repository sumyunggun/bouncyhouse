import { Component } from '@angular/core';

// Staff Account — db/schema/staff.ts. A Staff Account can hold more than
// one Role (GLOSSARY.md "Staff Account").
interface StaffRow {
  displayName: string;
  roles: string[];
}

@Component({
  selector: 'app-admin-staff',
  imports: [],
  templateUrl: './staff.component.html',
  styleUrl: './staff.component.css',
})
export class StaffComponent {
  readonly staffAccounts: StaffRow[] = [
    { displayName: 'Lerato Mabaso', roles: ['admin'] },
    { displayName: 'Sipho Nkosi', roles: ['content_writer'] },
    { displayName: 'Anri Botha', roles: ['accounting', 'content_writer'] },
  ];
}
