import { useContext } from 'react';
import BrandContext from '../context/BrandContext.js';

// Custom hook to access the BrandContext safely
export const useBrand = () => {
  const context = useContext(BrandContext);

  if (!context) {
    throw new Error('useBrand must be used within BrandProvider');
  }

  return context;
};
