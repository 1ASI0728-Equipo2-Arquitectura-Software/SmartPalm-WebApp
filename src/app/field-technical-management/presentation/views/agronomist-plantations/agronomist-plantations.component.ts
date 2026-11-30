import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs/operators';
import {
  AgronomistOperationsApiService,
  AgronomistPlantationDto,
} from '../../../infrastructure/agronomist-operations-api.service';
import { AuthService } from '../../../../shared/infrastructure/auth.service';
import { getApiErrorMessage } from '../../../../shared/infrastructure/api-error-message';
import { TranslationService } from '../../../../i18n/translation.service';

@Component({
  selector: 'app-agronomist-plantations',
  imports: [RouterLink],
  templateUrl: './agronomist-plantations.component.html',
})
export class AgronomistPlantationsComponent implements OnInit {
  private readonly api = inject(AgronomistOperationsApiService);
  private readonly auth = inject(AuthService);
  readonly t = inject(TranslationService);

  readonly plantations = signal<AgronomistPlantationDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    const agroId = Number(this.auth.currentUser?.id ?? 0);
    this.loading.set(true);
    this.error.set('');
    this.api
      .listAffiliatedPlantations(agroId)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (rows) => this.plantations.set(rows),
        error: (e) =>
          this.error.set(getApiErrorMessage(e, this.t.translate('plant.list.error.load'))),
      });
  }
}
