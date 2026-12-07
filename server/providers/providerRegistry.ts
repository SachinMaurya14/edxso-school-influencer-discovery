import type { ProviderDescriptor } from '../../shared/providerSchemas.ts';
import type { ProviderPreference } from '../../shared/schemas.ts';
import type { BoundedDatasetStore } from '../data/datasetStore.ts';
import { ImportDatasetProvider } from './importDatasetProvider.ts';
import { LicensedApiProviderContract } from './licensedProviderContract.ts';
import { TestDatasetProvider } from './testDatasetProvider.ts';
import type { DataProvider } from './types.ts';

export class ProviderRegistry {
  readonly testProvider: TestDatasetProvider;
  readonly importProvider: ImportDatasetProvider;
  readonly licensedProvider: LicensedApiProviderContract;
  private readonly providerMap: Map<ProviderPreference, DataProvider>;

  constructor(datasetStore: BoundedDatasetStore, fixturePath?: string) {
    this.testProvider = new TestDatasetProvider(datasetStore, fixturePath);
    this.importProvider = new ImportDatasetProvider(datasetStore);
    this.licensedProvider = new LicensedApiProviderContract();

    this.providerMap = new Map<ProviderPreference, DataProvider>([
      [this.testProvider.id, this.testProvider],
      [this.importProvider.id, this.importProvider],
      [this.licensedProvider.id, this.licensedProvider],
    ]);
  }

  getProvider(id: ProviderPreference): DataProvider {
    const provider = this.providerMap.get(id);
    if (!provider) {
      throw new Error(`Unknown provider id: ${id}`);
    }
    return provider;
  }

  async listDescriptors(sessionId: string): Promise<ProviderDescriptor[]> {
    return Promise.all([
      this.testProvider.getDescriptor(sessionId),
      this.importProvider.getDescriptor(sessionId),
      this.licensedProvider.getDescriptor(sessionId),
    ]);
  }
}
