import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { PublicConfig, Product } from '../lib/types';
import { setUsdRate } from '../lib/currency';

let configCache: PublicConfig | null = null;
let productsCache: Product[] | null = null;

export function useConfig() {
  const [config, setConfig] = useState<PublicConfig | null>(configCache);
  useEffect(() => {
    if (configCache) return;
    supabase.rpc('public_config').then(({ data }) => {
      configCache = data as PublicConfig; setConfig(configCache);
      setUsdRate((configCache as unknown as { usd_rate_fcfa?: number } | null)?.usd_rate_fcfa);
    });
  }, []);
  return config;
}

export function useProducts() {
  const [products, setProducts] = useState<Product[]>(productsCache ?? []);
  useEffect(() => {
    if (productsCache) return;
    supabase.from('products').select('*').eq('active', true).order('sort').then(({ data }) => {
      productsCache = (data as Product[]) ?? [];
      setProducts(productsCache);
    });
  }, []);
  return products;
}
