import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CategoryWithCount,
  CustomerWithStats,
  ProductWithInventory,
} from '@/types/models';
import { repositories } from '@/data/repositories';
import { filterPosProducts } from '@/lib/posCart';

interface UsePosCatalogOptions {
  dataVersion: number;
  selectedCustomer: CustomerWithStats | null;
  onSyncCustomer: (customer: CustomerWithStats | null) => void;
  onProductsLoaded?: (products: ProductWithInventory[]) => void;
}

// Loads POS catalog, categories, and customers with stale-response protection.
export function usePosCatalog({
  dataVersion,
  selectedCustomer,
  onSyncCustomer,
  onProductsLoaded,
}: UsePosCatalogOptions) {
  const [products, setProducts] = useState<ProductWithInventory[]>([]);
  const [categories, setCategories] = useState<CategoryWithCount[]>([]);
  const [customers, setCustomers] = useState<CustomerWithStats[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const selectedCustomerRef = useRef(selectedCustomer);
  selectedCustomerRef.current = selectedCustomer;
  const onSyncCustomerRef = useRef(onSyncCustomer);
  onSyncCustomerRef.current = onSyncCustomer;
  const onProductsLoadedRef = useRef(onProductsLoaded);
  onProductsLoadedRef.current = onProductsLoaded;
  const requestIdRef = useRef(0);

  const reload = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoadError(null);
    try {
      const [prods, cats, custs] = await Promise.all([
        repositories.products.getAll({ activeOnly: true }),
        repositories.categories.getAll(),
        repositories.customers.getAll(),
      ]);
      if (requestId !== requestIdRef.current) return;

      setProducts(prods);
      setCategories(cats);
      setCustomers(custs);
      onProductsLoadedRef.current?.(prods);

      const currentCustomer = selectedCustomerRef.current;
      if (currentCustomer) {
        const refreshed = custs.find((c) => c.id === currentCustomer.id) ?? null;
        if (!refreshed) {
          onSyncCustomerRef.current(null);
        } else if (
          refreshed.utangBalance !== currentCustomer.utangBalance ||
          refreshed.name !== currentCustomer.name
        ) {
          onSyncCustomerRef.current(refreshed);
        }
      }
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setLoadError(err instanceof Error ? err.message : 'Failed to load POS catalog.');
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, dataVersion]);

  const filteredProducts = useMemo(
    () => filterPosProducts(products, search, categoryFilter),
    [products, search, categoryFilter]
  );

  const upsertCustomer = useCallback((customer: CustomerWithStats) => {
    setCustomers((prev) => [customer, ...prev.filter((c) => c.id !== customer.id)]);
  }, []);

  return {
    products,
    filteredProducts,
    categories,
    customers,
    isLoading,
    loadError,
    search,
    categoryFilter,
    setSearch,
    setCategoryFilter,
    upsertCustomer,
    reload,
  };
}
