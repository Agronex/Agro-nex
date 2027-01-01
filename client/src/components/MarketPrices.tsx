import React, { useState, useEffect } from 'react';
import { RefreshCw, AlertTriangle, ShoppingCart } from 'lucide-react';
import { CropPrice } from '../types';
import { getCropPrices } from '../services/cropDataService';
import LoadingSpinner from './LoadingSpinner';
import { getTimeAgo } from '../utils/timeUtils';

const MarketPrices: React.FC = () => {
  const [prices, setPrices] = useState<CropPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  const fetchPrices = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else {
      setLoading(true);
      setError(null);
    }

    try {
      const data = await getCropPrices(isRefresh);
      setPrices(data);
      setLastUpdated(new Date());
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Failed to fetch crop prices';
      setError(errorMsg);
      setPrices([]);
    } finally {
      if (isRefresh) setRefreshing(false);
      else setLoading(false);
    }
  };

  useEffect(() => {
    fetchPrices();
  }, []);

  if (loading) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <div className="flex items-center justify-center h-48">
          <LoadingSpinner size="lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <div className="flex flex-col items-center justify-center h-48 text-center animate-fadeIn">
          <AlertTriangle className="w-12 h-12 text-red-500 mb-3" />
          <p className="text-gray-600 font-medium mb-4">{error}</p>
          <button 
            onClick={() => fetchPrices(false)}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (prices.length === 0) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <div className="flex flex-col items-center justify-center h-48 text-center animate-fadeIn">
          <ShoppingCart className="w-12 h-12 text-gray-300 mb-3" />
          <p className="text-gray-600 font-medium mb-4">No market data available</p>
          <p className="text-gray-400 text-sm mb-4">Please try again later</p>
          <button 
            onClick={() => fetchPrices(false)}
            className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
          >
            Refresh
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="surface market-report p-4 md:p-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 gap-4">
         <div>
           <span className="eyeline">Tamil Nadu / Commodities</span>
           <h1 className="view-title">Market Prices</h1>
           <p className="text-xs md:text-sm text-gray-600">Tamil Nadu market reports from data.gov.in. Prices may be delayed.</p>
         </div>
         <button
           onClick={() => fetchPrices(true)}
           disabled={refreshing}
           className="flex items-center justify-center space-x-2 px-4 py-2 bg-green-50 text-green-600 rounded-lg hover:bg-green-100 transition-colors disabled:opacity-50 min-h-10 min-w-12"
         >
           <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
           <span className="text-sm font-medium">Refresh</span>
         </button>
       </div>

       <div className="market-list">
         {prices.map((crop) => (
           <div key={crop.id} className="border border-gray-200 rounded-lg p-3 md:p-4 hover:shadow-sm transition-shadow">
             <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 md:gap-0">
               <div>
                 <h4 className="font-semibold text-sm md:text-base text-gray-800">{crop.name}</h4>
                 <p className="text-xs md:text-sm text-gray-600">{crop.market}</p>
               </div>
               <div className="text-right">
                 <div className="flex items-center justify-end space-x-2 mb-1">
                   <span className="text-base md:text-lg font-bold text-gray-800">
                     {crop.currentPrice.toLocaleString()} {crop.unit.split('/')[0]}
                   </span>
                   <span className="text-xs text-gray-500">/{crop.unit.split('/')[1]}</span>
                 </div>
                 <span className="text-xs text-gray-600">Modal price</span>
               </div>
             </div>
              
             <div className="mt-2">
               <div className="flex justify-between text-xs text-gray-500">
                 <span>Min ₹{crop.minPrice.toLocaleString()}</span>
                 <span>Max ₹{crop.maxPrice.toLocaleString()}</span>
               </div>
               <div className="relative mt-1 h-2 rounded-full bg-gray-200">
                 <div className="absolute inset-y-0 left-0 rounded-full bg-green-400" style={{ width: `${crop.maxPrice ? Math.min(100, (crop.modalPrice / crop.maxPrice) * 100) : 0}%` }} />
               </div>
             </div>

             {crop.arrivalDate && <p className="mt-2 text-xs text-gray-500">Arrival date: {crop.arrivalDate}</p>}
           </div>
         ))}
       </div>

       {/* Last Updated */}
       <div className="mt-4 text-center">
         <p className="text-xs text-gray-500">
           Loaded: {getTimeAgo(lastUpdated)}
         </p>
       </div>
     </div>
  );
};

export default MarketPrices;
