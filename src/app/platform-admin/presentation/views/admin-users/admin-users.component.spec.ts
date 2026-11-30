import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '../../../../i18n/translation.service';
import { AdminUserDeletionService } from '../../../application/admin-user-deletion.service';
import { AdminApiService, AdminUserDto } from '../../../infrastructure/admin-api.service';
import { AdminUsersComponent } from './admin-users.component';

describe('AdminUsersComponent', () => {
  const growers: AdminUserDto[] = [
    {
      id: 7,
      username: 'palm',
      fullName: 'Palm Grower',
      email: 'palm@example.com',
      role: 'PalmGrower',
    },
    {
      id: 8,
      username: 'agro',
      fullName: 'Agronomist',
      email: 'agro@example.com',
      role: 'Agronomist',
    },
  ];
  let api: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    api = {
      listUsers: vi.fn(() => of(growers)),
      listSubscriptionsForUsers: vi.fn(() =>
        of([
          { userId: 7, planType: 'Seed', status: 'Active' },
          { userId: 8, planType: 'Harvest', status: 'Active' },
        ]),
      ),
      listPlantations: vi.fn(() =>
        of([
          { id: 1, palmGrowerId: 7, hectares: 12 },
          { id: 2, palmGrowerId: 7, hectares: 8 },
        ]),
      ),
      listAdminGateways: vi.fn(() =>
        of([{ mac: 'AA:AA:AA:AA:AA:AA', status: 'offline', isConnected: false }]),
      ),
      getAdminGatewayDevices: vi.fn(() =>
        of({
          devices: [
            {
              deviceMac: 'BB:BB:BB:BB:BB:BB',
              ownerUserId: 7,
              plantationId: 1,
              sectorId: 1,
              isActive: true,
              isProvisioned: false,
            },
          ],
        }),
      ),
      getPlantation: vi.fn(() => of({ id: 1, name: 'Finca', sectors: [{ id: 1, name: 'Norte' }] })),
      getUser: vi.fn((id: number) => of(growers.find((user) => user.id === id))),
      createUser: vi.fn(),
      updatePlantation: vi.fn(() => of({})),
    };
    TestBed.configureTestingModule({
      imports: [AdminUsersComponent],
      providers: [
        provideRouter([]),
        { provide: AdminApiService, useValue: api },
        { provide: TranslationService, useValue: { translate: (key: string) => key } },
        {
          provide: AdminUserDeletionService,
          useValue: { deletingUserId: signal(null), lastResult: signal(null), start: vi.fn() },
        },
      ],
    });
  });

  it('joins real owners and filters name, ID, plan, hectares and devices', () => {
    const component = TestBed.createComponent(AdminUsersComponent).componentInstance;
    component.reload();
    expect(component.rows()[0].devices).toHaveLength(1);
    expect(component.rows()[0].devices[0].plantationName).toBe('Finca');
    expect(component.rows()[0].devices[0].sectorName).toBe('Norte');
    expect(component.rows()[1].devices).toHaveLength(0);
    expect(component.hectaresFor(component.rows()[0])).toBe(20);
    component.search.set('7');
    component.planFilter.set('Seed');
    component.minHectares.set('19');
    component.minDevices.set('1');
    expect(component.filteredRows().map((row) => row.id)).toEqual([7]);
    component.maxHectares.set('19');
    expect(component.filteredRows()).toEqual([]);
    component.search.set('agro');
    component.planFilter.set('all');
    component.minHectares.set('0');
    component.maxHectares.set('');
    component.minDevices.set('');
    expect(component.filteredRows()).toEqual([]);
  });

  it('shows an agronomist subscription in the directory, detail and plan filter', () => {
    const fixture = TestBed.createComponent(AdminUsersComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;

    expect(component.rows()[1].subscription).toMatchObject({
      planType: 'Harvest',
      status: 'Active',
    });
    component.roleFilter.set('agronomist');
    component.planFilter.set('Harvest');
    expect(component.filteredRows().map((row) => row.id)).toEqual([8]);
    expect(fixture.nativeElement.textContent).toContain('Harvest · Active');

    component.selectUser(growers[1]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Harvest');
    expect(fixture.nativeElement.textContent).toContain('Active');
  });

  it('does not present a failed inventory request as an empty directory', () => {
    api['getAdminGatewayDevices'].mockReturnValue(
      throwError(() => new Error('device inventory failed')),
    );
    const fixture = TestBed.createComponent(AdminUsersComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.loadError()).toBeTruthy();
    expect(fixture.nativeElement.textContent).not.toContain('admin.users.empty');
  });

  it('ignores a late response for a previously selected user', () => {
    const first = new Subject<AdminUserDto>();
    api['getUser'].mockImplementation((id: number) => (id === 7 ? first : of(growers[1])));
    const component = TestBed.createComponent(AdminUsersComponent).componentInstance;
    component.reload();
    component.selectUser(growers[0]);
    component.selectUser(growers[1]);
    first.next(growers[0]);
    first.complete();
    expect(component.selectedUser()?.id).toBe(8);
    expect(component.detailLoading()).toBe(false);
  });

  it('rejects names and usernames that become too short when trimmed', () => {
    const component = TestBed.createComponent(AdminUsersComponent).componentInstance;
    component.form.patchValue({
      fullName: ' a',
      username: '  a',
      email: 'a@example.com',
      password: 'abcdef',
    });
    component.submit();
    expect(api['createUser']).not.toHaveBeenCalled();
    expect(component.error()).toBe('admin.users.errorInvalid');
  });

  it('updates the selected growers plantation without discarding its coordinates', () => {
    api['listPlantations'].mockReturnValue(
      of([
        {
          id: 1,
          palmGrowerId: 7,
          name: 'Finca',
          hectares: 12,
          address: 'Pucallpa',
          coordinates: '-8,-74',
        },
      ]),
    );
    const component = TestBed.createComponent(AdminUsersComponent).componentInstance;
    component.reload();
    component.selectUser(growers[0]);
    component.editPlantation(component.selectedUser()!.plantations[0]);
    component.plantationForm.patchValue({ name: 'Finca nueva' });
    component.savePlantation();
    expect(api['updatePlantation']).toHaveBeenCalledWith(1, {
      name: 'Finca nueva',
      hectares: 12,
      address: 'Pucallpa',
      coordinates: '-8,-74',
    });
  });

  it('keeps plantation editing open and shows permission failures', () => {
    api['listPlantations'].mockReturnValue(
      of([{ id: 1, palmGrowerId: 7, name: 'Finca', hectares: 12, address: 'Pucallpa' }]),
    );
    api['updatePlantation'].mockReturnValue(throwError(() => new Error('Forbidden')));
    const component = TestBed.createComponent(AdminUsersComponent).componentInstance;
    component.reload();
    component.selectUser(growers[0]);
    component.editPlantation(component.selectedUser()!.plantations[0]);
    component.savePlantation();
    expect(component.editingPlantationId()).toBe(1);
    expect(component.error()).toBeTruthy();
    expect(component.success()).toBe('');
  });

  it('hides the create form by default and opens it via openCreateUser / closes via backToList', () => {
    const fixture = TestBed.createComponent(AdminUsersComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.creatingUser()).toBe(false);
    expect(fixture.nativeElement.querySelector('#create-user')).toBeNull();

    component.openCreateUser();
    fixture.detectChanges();
    expect(component.creatingUser()).toBe(true);
    expect(fixture.nativeElement.querySelector('#create-user')).not.toBeNull();

    component.backToList();
    fixture.detectChanges();
    expect(component.creatingUser()).toBe(false);
    expect(fixture.nativeElement.querySelector('#create-user')).toBeNull();
  });
});
