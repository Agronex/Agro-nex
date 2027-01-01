import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, Edit2, Trash2, Calendar } from 'lucide-react';
import { CropRecord } from '../types';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { formatDate, getDaysDifference } from '../utils/dateUtils';
import { addActivity } from '../utils/activityStore';
import Button from './Button';
import Card from './Card';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';

const FarmLogbook: React.FC = () => {
  const { user } = useAuth();
  const storageKey = `farm-records-${user?.uid || 'guest'}`;
  const [records, setRecords] = useLocalStorage<CropRecord[]>(storageKey, []);
  const [syncError, setSyncError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!user) return;
    return onSnapshot(collection(db, 'users', user.uid, 'cropRecords'), { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      const remote = snapshot.docs.map(entry => ({ ...entry.data(), id: entry.id } as CropRecord));
      const removed = new Set(snapshot.docChanges().filter(c => c.type === 'removed').map(c => c.doc.id));
      const synced = new Set(remote.map(record => record.id));
      // Preserve legacy timestamp IDs that may only exist on this device.
      setRecords(previous => [...remote, ...previous.filter(r => /^\d+$/.test(r.id) && !synced.has(r.id) && !removed.has(r.id))]);
    }, () => setSyncError('Unable to sync. Showing records stored on this device.'));
  }, [user, setRecords]);
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CropRecord | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    cropName: '',
    variety: '',
    plantingDate: '',
    expectedHarvest: '',
    area: '',
    location: '',
    notes: ''
  });

  const showSuccess = (msg: string) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(null), 3000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    if (!formData.cropName.trim() || !Number.isFinite(Number(formData.area)) || !(Number(formData.area) > 0) || formData.expectedHarvest < formData.plantingDate) {
      setSyncError('Enter a crop name, positive area and a harvest date on or after planting.');
      return;
    }
    const today = new Date();
    const date = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    
    const newRecord: CropRecord = {
      id: editingRecord?.id || doc(collection(db, 'users', user.uid, 'cropRecords')).id,
      cropName: formData.cropName.trim(),
      variety: formData.variety,
      plantingDate: formData.plantingDate,
      expectedHarvest: formData.expectedHarvest,
      area: parseFloat(formData.area),
      location: formData.location,
      status: date > formData.expectedHarvest
        ? 'harvested'
        : formData.plantingDate >= date ? 'planted' : 'growing',
      notes: formData.notes
    };

    setSaving(true);
    setSyncError('');
    try {
      await setDoc(doc(db, 'users', user.uid, 'cropRecords', newRecord.id), newRecord, { merge: true });
    } catch {
      setSyncError('Record was not saved. Please retry.');
      return;
    } finally {
      setSaving(false);
    }
    setRecords(previous => [newRecord, ...previous.filter(r => r.id !== newRecord.id)]);
    if (editingRecord) {
      showSuccess('Record updated successfully');
      addActivity({ type: 'logbook_edit', title: 'Crop record updated', detail: `${newRecord.cropName} (${newRecord.area} ha)`, color: 'blue' }, user?.uid);
    } else {
      showSuccess('Record added successfully');
      addActivity({ type: 'logbook_add', title: 'New crop record added', detail: `${newRecord.cropName} — ${newRecord.area} ha at ${newRecord.location || 'unknown location'}`, color: 'green' }, user?.uid);
    }

    resetForm();
  };

  const resetForm = () => {
    setFormData({
      cropName: '',
      variety: '',
      plantingDate: '',
      expectedHarvest: '',
      area: '',
      location: '',
      notes: ''
    });
    setShowForm(false);
    setEditingRecord(null);
  };

  const handleEdit = (record: CropRecord) => {
    setFormData({
      cropName: record.cropName,
      variety: record.variety,
      plantingDate: record.plantingDate,
      expectedHarvest: record.expectedHarvest,
      area: record.area.toString(),
      location: record.location,
      notes: record.notes
    });
    setEditingRecord(record);
    setShowForm(true);
  };

  const handleDelete = (id: string) => {
    setDeleteConfirm(id);
  };

  const confirmDelete = async (id: string) => {
    if (!user || saving) return;
    const rec = records.find(r => r.id === id);
    setSaving(true);
    setSyncError('');
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'cropRecords', id));
    } catch {
      setSyncError('Record was not deleted. Please retry.');
      return;
    } finally {
      setSaving(false);
    }
    setRecords(previous => previous.filter(record => record.id !== id));
    setDeleteConfirm(null);
    showSuccess('Record deleted successfully');
    if (rec) addActivity({ type: 'logbook_delete', title: 'Crop record removed', detail: rec.cropName, color: 'red' }, user?.uid);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'planted': return 'bg-blue-100 text-blue-800';
      case 'growing': return 'bg-green-100 text-green-800';
      case 'harvested': return 'bg-gray-100 text-gray-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  const getDaysToHarvest = (expectedHarvest: string) => {
    return getDaysDifference(new Date(), expectedHarvest);
  };

  return (
    <Card className="logbook">
      {syncError && <p role="alert" className="text-red-700">{syncError}</p>}
      {successMessage && (
        <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-lg flex items-center justify-between">
          <p role="status" className="text-green-800 font-medium">{successMessage}</p>
          <button
            onClick={() => setSuccessMessage(null)}
            aria-label="Dismiss message"
            className="text-green-600 hover:text-green-700"
          >
            ✕
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-3 items-center justify-between mb-6">
        <div className="flex items-center space-x-3">
          <BookOpen className="w-6 h-6 text-green-600" />
          <h1 className="view-title">Farm Logbook</h1>
        </div>
        <Button
          onClick={() => setShowForm(true)}
          variant="primary"
          size="md"
          className="flex items-center space-x-2"
        >
          <Plus className="w-4 h-4" />
          <span>Add Record</span>
        </Button>
      </div>

      {/* Add/Edit Form */}
      {showForm && (
        <div className="mb-6 bg-gray-50 rounded-xl p-3 sm:p-6 border border-gray-200">
          <h4 className="font-semibold text-gray-800 mb-4">
            {editingRecord ? 'Edit Record' : 'Add New Record'}
          </h4>
          <form onSubmit={handleSubmit} className="space-y-4">
            <fieldset className="space-y-4" disabled={saving}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Crop Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={formData.cropName}
                  aria-label="Crop Name"
                  onChange={(e) => setFormData({...formData, cropName: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Variety
                </label>
                <input
                  type="text"
                  value={formData.variety}
                  aria-label="Variety"
                  onChange={(e) => setFormData({...formData, variety: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Planting Date *
                </label>
                <input
                  type="date"
                  required
                  value={formData.plantingDate}
                  aria-label="Planting Date"
                  onChange={(e) => setFormData({...formData, plantingDate: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Expected Harvest *
                </label>
                <input
                  type="date"
                  required
                  value={formData.expectedHarvest}
                  aria-label="Expected Harvest"
                  min={formData.plantingDate}
                  onChange={(e) => setFormData({...formData, expectedHarvest: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Area (hectares) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={formData.area}
                  aria-label="Area (hectares)"
                  onChange={(e) => setFormData({...formData, area: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Location
                </label>
                <input
                  type="text"
                  value={formData.location}
                  aria-label="Location"
                  onChange={(e) => setFormData({...formData, location: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Notes
              </label>
              <textarea
                rows={3}
                value={formData.notes}
                aria-label="Notes"
                onChange={(e) => setFormData({...formData, notes: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                placeholder="Add any additional notes..."
              />
            </div>
            <div className="flex space-x-3">
              <Button
                type="submit"
                variant="primary"
                size="md"
              >
                {editingRecord ? 'Update Record' : 'Add Record'}
              </Button>
              <Button
                type="button"
                onClick={resetForm}
                variant="secondary"
                size="md"
              >
                Cancel
              </Button>
            </div>
            </fieldset>
          </form>
        </div>
      )}

      {/* Records List */}
      {records.length > 0 ? (
        <div className="space-y-4">
          {records.map((record) => (
            <div key={record.id} className="relative border border-gray-200 rounded-lg p-4 hover:shadow-sm transition-shadow">
              <div className="flex flex-col items-start justify-between gap-2 sm:flex-row">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-2 break-all">
                    <h4 className="text-lg font-semibold text-gray-800">
                      {record.cropName}
                      {record.variety && <span className="text-gray-600"> ({record.variety})</span>}
                    </h4>
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(record.status)}`}>
                      {record.status}
                    </span>
                  </div>
                  <div className="log-meta grid grid-cols-2 xl:grid-cols-4 gap-4 text-sm text-gray-600">
                    <div>
                      <span className="font-medium">Area:</span> {record.area} hectares
                    </div>
                    <div>
                      <span className="font-medium">Planted:</span> {formatDate(record.plantingDate)}
                    </div>
                    <div>
                      <span className="font-medium">Expected Harvest:</span> {formatDate(record.expectedHarvest)}
                    </div>
                    <div>
                      <span className="font-medium">Days to Harvest:</span> 
                      <span className={`ml-1 ${getDaysToHarvest(record.expectedHarvest) < 0 ? 'text-red-600' : 'text-green-600'}`}>
                        {getDaysToHarvest(record.expectedHarvest) < 0 ? 'Overdue' : `${getDaysToHarvest(record.expectedHarvest)} days`}
                      </span>
                    </div>
                  </div>
                  {record.location && (
                    <div className="mt-2 text-sm text-gray-600">
                      <span className="font-medium">Location:</span> {record.location}
                    </div>
                  )}
                  {record.notes && (
                    <div className="mt-2 text-sm text-gray-700">
                      <span className="font-medium">Notes:</span> {record.notes}
                    </div>
                  )}
                </div>
                <div className="flex gap-3 ml-4">
                  <button
                    onClick={() => handleEdit(record)}
                    aria-label={`Edit ${record.cropName}`}
                    disabled={saving}
                    className="px-3 py-2 min-h-12 min-w-12 text-gray-600 hover:text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(record.id)}
                    aria-label={`Delete ${record.cropName}`}
                    disabled={saving}
                    className="px-3 py-2 min-h-12 min-w-12 text-gray-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                {deleteConfirm === record.id && (
                  <dialog ref={node => { if (node && !node.open) node.showModal() }}
                    onCancel={() => setDeleteConfirm(null)} aria-labelledby="record-title" className="confirm-dialog p-6">
                    <h3 id="record-title" className="text-lg mb-4">Delete this record?</h3>
                    <p className="text-gray-600 mb-6">{record.cropName} · {record.area} hectares</p>
                    <div className="flex justify-end gap-2">
                      <Button onClick={() => setDeleteConfirm(null)} variant="ghost" size="sm">
                        Cancel
                      </Button>
                      <Button
                        onClick={() => confirmDelete(record.id)}
                        disabled={saving}
                        variant="danger"
                        size="sm"
                      >
                        Delete
                      </Button>
                    </div>
                  </dialog>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-12">
          <Calendar className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h4 className="text-lg font-semibold text-gray-600 mb-2">No records yet. Start logging!</h4>
          <p className="text-gray-500">
            Start tracking your crops by adding your first record
          </p>
        </div>
      )}
    </Card>
  );
};

export default FarmLogbook;
