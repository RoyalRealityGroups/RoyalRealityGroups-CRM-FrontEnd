import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Paper,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  InputAdornment,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  Grid,
  Typography,
  Alert,
  FormHelperText,
  Tabs,
  Tab,
} from '@mui/material';
import { DataGrid } from '@mui/x-data-grid';
import type { GridColDef, GridPaginationModel } from '@mui/x-data-grid';
import {
  Edit as EditIcon,
  Delete as DeleteIcon,
  Search as SearchIcon,
  Visibility as ViewIcon,
  EventNote as FollowUpIcon,
  FileDownload as ExcelIcon,
  PictureAsPdf as PdfIcon,
  FiberNew as NewLeadIcon,
  LocalFireDepartment as HotLeadIcon,
  EmojiEvents as ProspectIcon,
} from '@mui/icons-material';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store/store';
import { hasPermission } from '../../utils/permissions';
import { leadApi } from '../../api/lead.api';
import apiClient from '../../api/axios.config';
import ScreenHeader from '../../components/common/ScreenHeader';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { useBreadcrumbs } from '../../contexts/BreadcrumbContext';
import { useToast } from '../../contexts/ToastContext';
import { usePageTitle } from '../../hooks';
import HomeIcon from '@mui/icons-material/Home';
import PersonIcon from '@mui/icons-material/Person';
import type { Lead, LeadFormData, LeadChoices } from '../../types/lead.types';

const statusColors: Record<string, 'default' | 'primary' | 'secondary' | 'error' | 'info' | 'success' | 'warning'> = {
  ONGOING: 'warning',
  LIVE: 'success',
  DEAD: 'error',
};

const emptyForm: LeadFormData = {
  name: '',
  mobile: '',
  alternate_number: '',
  email: '',
  budget: '',
  preferred_area: '',
  property_requirement: '',
  lead_source: '',
  status: 'ONGOING',
  bucket: 'NEW_LEAD',
  assigned_employee_id: '',
  remarks: '',
  lead_date: new Date().toISOString().split('T')[0],
  lead_time: new Date().toTimeString().slice(0, 5),
};

const LeadList: React.FC = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const user = useSelector((state: RootState) => state.auth.user);
  const canExport = hasPermission(user, 'export_lead');
  const { setBreadcrumbs } = useBreadcrumbs();
  const { success: toastSuccess, error: toastError } = useToast();
  usePageTitle('Leads');

  // List state
  const [paginationModel, setPaginationModel] = useState<GridPaginationModel>({ page: 0, pageSize: 20 });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createdByFilter, setCreatedByFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [bucketTab, setBucketTab] = useState(0); // 0=New Lead, 1=Hot Lead, 2=Prospects

  const BUCKET_TABS = [
    { label: 'New Leads', value: 'NEW_LEAD', color: '#1976d2', icon: <NewLeadIcon /> },
    { label: 'Hot Leads', value: 'HOT_LEAD', color: '#e53935', icon: <HotLeadIcon /> },
    { label: 'Prospects', value: 'PROSPECTS', color: '#2e7d32', icon: <ProspectIcon /> },
  ];

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [form, setForm] = useState<LeadFormData>(emptyForm);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [viewItem, setViewItem] = useState<Lead | null>(null);
  const [duplicates, setDuplicates] = useState<any[] | null>(null);
  // ponytail: per-field errors from DRF validation response (data.errors)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setBreadcrumbs([
      { label: 'Home', path: '/', icon: <HomeIcon fontSize="small" /> },
      { label: 'Lead Management', path: '/lead', icon: <PersonIcon fontSize="small" /> },
      { label: 'Leads' },
    ]);
    return () => setBreadcrumbs([]);
  }, [setBreadcrumbs]);

  // --- Queries ---
  const { data: leadsData, isLoading, refetch } = useQuery({
    queryKey: ['leads', paginationModel, searchQuery, statusFilter, createdByFilter, fromDate, toDate, bucketTab],
    queryFn: () =>
      leadApi.getLeads({
        page: paginationModel.page + 1,
        page_size: paginationModel.pageSize,
        search: searchQuery || undefined,
        status: statusFilter || undefined,
        created_by_identifier: createdByFilter || undefined,
        bucket: BUCKET_TABS[bucketTab].value,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
      }),
    staleTime: 0,
  });

  const { data: choices } = useQuery<LeadChoices>({
    queryKey: ['lead-choices'],
    queryFn: () => leadApi.getChoices(),
    staleTime: 5 * 60 * 1000,
  });

  const { data: usersData } = useQuery({
    queryKey: ['lead-users'],
    queryFn: () => leadApi.getUsers(),
    staleTime: 5 * 60 * 1000,
  });
  const users: { id: string; name: string }[] = usersData || [];

  // --- Mutations ---
  const saveMutation = useMutation({
    mutationFn: (data: LeadFormData) =>
      editing ? leadApi.updateLead(editing.id, data) : leadApi.createLead(data),
    onSuccess: () => {
      toastSuccess(editing ? 'Lead updated' : 'Lead created');
      handleCloseDialog();
      refetch();
    },
    onError: (err: any) => {
      const resData = err.response?.data;
      // ponytail: surface per-field errors from DRF validation response
      const apiErrors = resData?.errors;
      if (apiErrors && typeof apiErrors === 'object' && !Array.isArray(apiErrors) && !apiErrors.has_duplicates) {
        const flat: Record<string, string> = {};
        for (const [k, v] of Object.entries(apiErrors)) {
          if (Array.isArray(v) && v.length > 0) flat[k] = String(v[0]);
          else if (typeof v === 'string') flat[k] = v;
        }
        // ponytail: form field is `assigned_employee_id` but API keys it as `assigned_employee`
        if (flat.assigned_employee && !flat.assigned_employee_id) {
          flat.assigned_employee_id = flat.assigned_employee;
        }
        if (Object.keys(flat).length > 0) {
          setFieldErrors(flat);
          toastError(Object.values(flat)[0]);
          return;
        }
      }
      setFieldErrors({});
      if (resData?.has_duplicates && resData?.duplicates) {
        setDuplicates(resData.duplicates);
      } else {
        toastError(resData?.detail || resData?.message || resData?.non_field_errors?.[0] || 'Save failed');
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => leadApi.deleteLead(id),
    onSuccess: () => {
      toastSuccess('Lead deleted');
      setDeleteId(null);
      refetch();
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.detail || err?.response?.data?.error || 'Failed to delete lead';
      toastError(msg);
    },
  });

  // --- Dialog handlers ---
  const handleExport = async (format: 'excel' | 'pdf') => {
    try {
      const params: any = {
        export_type: format,
        search: searchQuery || undefined,
        status: statusFilter || undefined,
        created_by_identifier: createdByFilter || undefined,
        from_date: fromDate || undefined,
        to_date: toDate || undefined,
      };
      const response = await apiClient.get('/api/lead/leads/export/', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([response.data]);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Lead_Report.${format === 'excel' ? 'xlsx' : 'pdf'}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch {
      toastError(`Failed to export as ${format.toUpperCase()}`);
    }
  };

  const handleOpenCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      lead_date: new Date().toISOString().split('T')[0],
      lead_time: new Date().toTimeString().slice(0, 5),
    });
    setFieldErrors({});
    setDuplicates(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (item: Lead) => {
    setEditing(item);
    setFieldErrors({});
    setDuplicates(null);
    const createdOn = item.created_on ? new Date(item.created_on) : null;
    setForm({
      name: item.name || '',
      mobile: item.mobile || '',
      alternate_number: item.alternate_number || '',
      email: item.email || '',
      budget: item.budget || '',
      preferred_area: item.preferred_area || '',
      property_requirement: item.property_requirement || '',
      lead_source: item.lead_source || '',
      status: item.status || 'ONGOING',
      bucket: item.bucket || '',
      assigned_employee_id: item.assigned_employee?.id || '',
      remarks: item.remarks || '',
      lead_date: createdOn ? createdOn.toISOString().split('T')[0] : '',
      lead_time: createdOn ? createdOn.toTimeString().slice(0, 5) : '',
    });
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditing(null);
    setForm(emptyForm);
    setFieldErrors({});
  };

  const handleSubmit = () => {
    if (!form.name || !form.mobile || !form.lead_source) {
      toastError('Name, Mobile, and Lead Source are required');
      return;
    }
    if (!/^\d{10}$/.test(form.mobile)) {
      toastError('Mobile number must be exactly 10 digits');
      return;
    }
    if (form.alternate_number && !/^\d{10}$/.test(form.alternate_number)) {
      toastError('Alternate number must be exactly 10 digits');
      return;
    }
    const payload: any = {
      name: form.name,
      mobile: form.mobile,
      lead_source: form.lead_source,
      status: form.status,
    };
    if (form.alternate_number) payload.alternate_number = form.alternate_number;
    if (form.email) payload.email = form.email;
    if (form.budget) payload.budget = form.budget;
    if (form.preferred_area) payload.preferred_area = form.preferred_area;
    if (form.property_requirement) payload.property_requirement = form.property_requirement;
    if (form.remarks) payload.remarks = form.remarks;
    if (form.bucket) payload.bucket = form.bucket;
    if (form.assigned_employee_id) payload.assigned_employee = form.assigned_employee_id;
    if (form.cross_lead_override) payload.cross_lead_override = true;
    // Send date/time as created_on (ISO datetime)
    if (form.lead_date) {
      const time = form.lead_time || '00:00';
      payload.created_on = `${form.lead_date}T${time}:00`;
    }
    saveMutation.mutate(payload);
  };

  // --- Columns ---
  const columns: GridColDef<Lead>[] = [
    { field: 'code', headerName: 'Lead ID', width: 110 },
    { field: 'name', headerName: 'Name', flex: 1, minWidth: 140 },
    {
      field: 'created_on', headerName: 'Created At', width: 155,
      valueGetter: (value: any) => {
        if (!value) return '-';
        const d = new Date(value);
        return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      },
    },
    { field: 'mobile', headerName: 'Mobile', width: 130 },
    {
      field: 'lead_source', headerName: 'Source', width: 120,
      valueGetter: (value) => choices?.lead_sources.find((s) => s.value === value)?.label || value,
    },
    {
      field: 'status', headerName: 'Status', width: 160, headerAlign: 'center', align: 'center',
      renderCell: (params) => (
        <Select
          value={params.value}
          size="small"
          variant="outlined"
          IconComponent={() => null}
          sx={{
            height: 32,
            '& .MuiSelect-select': { py: 0.5, pr: '8px !important', display: 'flex', alignItems: 'center', justifyContent: 'center' },
            '& .MuiOutlinedInput-notchedOutline': { border: 'none' },
            '&:hover .MuiOutlinedInput-notchedOutline': { border: 'none' },
          }}
          onChange={async (e) => {
            const newStatus = e.target.value;
            try {
              await leadApi.updateLead(params.row.id, {
                name: params.row.name,
                mobile: params.row.mobile,
                lead_source: params.row.lead_source,
                assigned_employee: params.row.assigned_employee?.id || null,
                status: newStatus,
              } as any);
              toastSuccess('Status updated');
              refetch();
            } catch {
              toastError('Failed to update status');
            }
          }}
          renderValue={(value) => (
            <Chip
              label={choices?.lead_statuses.find((s) => s.value === value)?.label || value}
              color={statusColors[value as string] || 'default'}
              size="small"
            />
          )}
        >
          {(choices?.lead_statuses || []).map((s) => (
            <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>
          ))}
        </Select>
      ),
    },
    {
      field: 'assigned_employee', headerName: 'Assigned To', width: 130,
      valueGetter: (value: any) => value?.name || '-',
    },
    {
      field: 'created_by_name', headerName: 'Created By', width: 130,
      valueGetter: (value: any) => value || '-',
    },
    {
      field: 'bucket', headerName: 'Bucket', width: 160, headerAlign: 'center', align: 'center',
      renderCell: (params) => {
        const bucketColors: Record<string, 'default' | 'warning' | 'success'> = {
          NEW_LEAD: 'default',
          HOT_LEAD: 'warning',
          PROSPECTS: 'success',
        };
        return (
          <Select
            value={params.value || ''}
            size="small"
            variant="outlined"
            IconComponent={() => null}
            displayEmpty
            sx={{
              height: 32,
              '& .MuiSelect-select': { py: 0.5, pr: '8px !important', display: 'flex', alignItems: 'center', justifyContent: 'center' },
              '& .MuiOutlinedInput-notchedOutline': { border: 'none' },
              '&:hover .MuiOutlinedInput-notchedOutline': { border: 'none' },
            }}
            onChange={async (e) => {
              const newBucket = e.target.value;
              try {
                await leadApi.updateLead(params.row.id, {
                  name: params.row.name,
                  mobile: params.row.mobile,
                  lead_source: params.row.lead_source,
                  assigned_employee: params.row.assigned_employee?.id || null,
                  status: params.row.status,
                  bucket: newBucket || null,
                } as any);
                toastSuccess('Bucket updated');
                refetch();
              } catch {
                toastError('Failed to update bucket');
              }
            }}
            renderValue={(value) => {
              if (!value) return <Chip label="— None —" size="small" />;
              const label = choices?.lead_buckets?.find((b) => b.value === value)?.label || value;
              return <Chip label={label} color={bucketColors[value as string] || 'default'} size="small" />;
            }}
          >
            <MenuItem value="">— None —</MenuItem>
            {(choices?.lead_buckets || []).map((b) => (
              <MenuItem key={b.value} value={b.value}>{b.label}</MenuItem>
            ))}
          </Select>
        );
      },
    },
    {
      field: 'actions', headerName: 'Actions', width: 160, sortable: false, filterable: false,
      renderCell: (params) => (
        <Box>
          <Tooltip title="View">
            <IconButton size="small" onClick={() => setViewItem(params.row)}>
              <ViewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Edit">
            <IconButton size="small" onClick={() => handleOpenEdit(params.row)}>
              <EditIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Follow-up">
            <IconButton size="small" color="success" onClick={() => navigate('/lead/follow-ups', { state: { leadId: params.row.id, leadCode: params.row.code, leadName: params.row.name, leadMobile: params.row.mobile, leadEmail: params.row.email } })}>
              <FollowUpIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Delete">
            <IconButton size="small" color="error" onClick={() => setDeleteId(params.row.id)}>
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];

  return (
    <Box sx={{ p: 2 }}>
      <ScreenHeader
        title="Leads"
        showAddButton
        addButtonText="Add Lead"
        onAdd={handleOpenCreate}
      />

      {/* Bucket Tabs — color-coded pipeline segments */}
      <Paper sx={{ mb: 2, p: 0.75, bgcolor: 'action.hover' }}>
        <Tabs
          value={bucketTab}
          onChange={(_, newValue) => { setBucketTab(newValue); setPaginationModel((p) => ({ ...p, page: 0 })); }}
          variant="fullWidth"
          TabIndicatorProps={{ sx: { display: 'none' } }}
          sx={{
            minHeight: 0,
            '& .MuiTabs-flexContainer': { gap: 1 },
            '& .MuiTab-root': {
              minHeight: 44,
              borderRadius: 1.5,
              fontWeight: 600,
              textTransform: 'none',
              fontSize: '0.9rem',
              color: 'text.secondary',
              transition: 'all 0.2s ease',
              gap: 0.75,
            },
            '& .MuiTab-root:hover': {
              bgcolor: 'background.paper',
              color: 'text.primary',
            },
          }}
        >
          {BUCKET_TABS.map((tab, idx) => {
            const selected = bucketTab === idx;
            return (
              <Tab
                key={tab.value}
                icon={tab.icon}
                iconPosition="start"
                label={tab.label}
                sx={{
                  ...(selected && {
                    bgcolor: tab.color,
                    color: '#fff !important',
                    boxShadow: 2,
                    '&:hover': { bgcolor: tab.color, color: '#fff !important' },
                  }),
                }}
              />
            );
          })}
        </Tabs>
      </Paper>

      <Paper sx={{ p: 2, mb: 2 }}>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
          <TextField
            size="small"
            placeholder="Search leads..."
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPaginationModel((p) => ({ ...p, page: 0 })); }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> }}
            sx={{ width: 300 }}
          />
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel shrink>Status</InputLabel>
            <Select
              value={statusFilter}
              label="Status"
              displayEmpty
              notched
              onChange={(e) => { setStatusFilter(e.target.value); setPaginationModel((p) => ({ ...p, page: 0 })); }}
            >
              <MenuItem value="">All</MenuItem>
              {choices?.lead_statuses.map((s) => (
                <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 180 }}>
            <InputLabel shrink>Generated By</InputLabel>
            <Select
              value={createdByFilter}
              label="Generated By"
              displayEmpty
              notched
              onChange={(e) => { setCreatedByFilter(e.target.value); setPaginationModel((p) => ({ ...p, page: 0 })); }}
            >
              <MenuItem value="">All Employees</MenuItem>
              {users.map((u) => (
                <MenuItem key={u.id} value={u.id}>{u.name}</MenuItem>
              ))}
            </Select>
          </FormControl>
          <TextField
            size="small"
            type="date"
            label="From Date"
            value={fromDate}
            onChange={(e) => { setFromDate(e.target.value); setPaginationModel((p) => ({ ...p, page: 0 })); }}
            InputLabelProps={{ shrink: true }}
            sx={{ width: 160 }}
          />
          <TextField
            size="small"
            type="date"
            label="To Date"
            value={toDate}
            onChange={(e) => { setToDate(e.target.value); setPaginationModel((p) => ({ ...p, page: 0 })); }}
            InputLabelProps={{ shrink: true }}
            sx={{ width: 160 }}
          />
          {(fromDate || toDate) && (
            <Button size="small" variant="text" onClick={() => { setFromDate(''); setToDate(''); setPaginationModel((p) => ({ ...p, page: 0 })); }}>
              Clear Dates
            </Button>
          )}
          {canExport && (
            <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
              <Button size="small" variant="outlined" startIcon={<ExcelIcon />} onClick={() => handleExport('excel')}>
                Excel
              </Button>
              <Button size="small" variant="outlined" startIcon={<PdfIcon />} onClick={() => handleExport('pdf')}>
                PDF
              </Button>
            </Box>
          )}
        </Box>
      </Paper>

      <Paper sx={{ height: 620 }}>
        <DataGrid
          rows={leadsData?.results || []}
          columns={columns}
          loading={isLoading}
          rowCount={leadsData?.count || 0}
          paginationMode="server"
          paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel}
          pageSizeOptions={[10, 20, 50, 100]}
          disableRowSelectionOnClick
        />
      </Paper>

      {/* Create / Edit Dialog */}
      <Dialog open={dialogOpen} onClose={handleCloseDialog} maxWidth="md" fullWidth>
        <DialogTitle>{editing ? 'Edit Lead' : 'Add Lead'}</DialogTitle>
        <DialogContent>
          <Grid container spacing={2} sx={{ mt: 1 }}>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField fullWidth required label="Name"
                value={form.name}
                onChange={(e) => { setForm({ ...form, name: e.target.value }); setFieldErrors((p) => { if (!p.name) return p; const n = { ...p }; delete n.name; return n; }); }}
                error={!!fieldErrors.name}
                helperText={fieldErrors.name} />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField fullWidth required label="Mobile"
                value={form.mobile}
                inputProps={{ maxLength: 10 }}
                onChange={(e) => { setForm({ ...form, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) }); setFieldErrors((p) => { if (!p.mobile) return p; const n = { ...p }; delete n.mobile; return n; }); }}
                error={!!fieldErrors.mobile}
                helperText={fieldErrors.mobile} />
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <TextField fullWidth label="Lead Date" type="date"
                value={form.lead_date || ''}
                onChange={(e) => setForm({ ...form, lead_date: e.target.value })}
                InputLabelProps={{ shrink: true }} />
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <TextField fullWidth label="Lead Time" type="time"
                value={form.lead_time || ''}
                onChange={(e) => setForm({ ...form, lead_time: e.target.value })}
                InputLabelProps={{ shrink: true }} />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField fullWidth label="Alternate Number"
                value={form.alternate_number}
                inputProps={{ maxLength: 10 }}
                onChange={(e) => { setForm({ ...form, alternate_number: e.target.value.replace(/\D/g, '').slice(0, 10) }); setFieldErrors((p) => { if (!p.alternate_number) return p; const n = { ...p }; delete n.alternate_number; return n; }); }}
                error={!!fieldErrors.alternate_number}
                helperText={fieldErrors.alternate_number} />
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <TextField fullWidth label="Email"
                value={form.email}
                onChange={(e) => { setForm({ ...form, email: e.target.value }); setFieldErrors((p) => { if (!p.email) return p; const n = { ...p }; delete n.email; return n; }); }}
                error={!!fieldErrors.email}
                helperText={fieldErrors.email} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth label="Budget"
                value={form.budget}
                onChange={(e) => { setForm({ ...form, budget: e.target.value }); setFieldErrors((p) => { if (!p.budget) return p; const n = { ...p }; delete n.budget; return n; }); }}
                error={!!fieldErrors.budget}
                helperText={fieldErrors.budget} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth label="Preferred Area"
                value={form.preferred_area}
                onChange={(e) => { setForm({ ...form, preferred_area: e.target.value }); setFieldErrors((p) => { if (!p.preferred_area) return p; const n = { ...p }; delete n.preferred_area; return n; }); }}
                error={!!fieldErrors.preferred_area}
                helperText={fieldErrors.preferred_area} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth label="Property Requirement"
                value={form.property_requirement}
                onChange={(e) => { setForm({ ...form, property_requirement: e.target.value }); setFieldErrors((p) => { if (!p.property_requirement) return p; const n = { ...p }; delete n.property_requirement; return n; }); }}
                error={!!fieldErrors.property_requirement}
                helperText={fieldErrors.property_requirement} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <FormControl fullWidth required error={!!fieldErrors.lead_source}>
                <InputLabel>Lead Source</InputLabel>
                <Select label="Lead Source" value={form.lead_source}
                  onChange={(e) => { setForm({ ...form, lead_source: e.target.value }); setFieldErrors((p) => { if (!p.lead_source) return p; const n = { ...p }; delete n.lead_source; return n; }); }}>
                  {(choices?.lead_sources || []).map((s) => (
                    <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>
                  ))}
                </Select>
                {fieldErrors.lead_source && <FormHelperText>{fieldErrors.lead_source}</FormHelperText>}
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <FormControl fullWidth error={!!fieldErrors.status}>
                <InputLabel>Status</InputLabel>
                <Select label="Status" value={form.status}
                  onChange={(e) => { setForm({ ...form, status: e.target.value }); setFieldErrors((p) => { if (!p.status) return p; const n = { ...p }; delete n.status; return n; }); }}>
                  {(choices?.lead_statuses || []).map((s) => (
                    <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>
                  ))}
                </Select>
                {fieldErrors.status && <FormHelperText>{fieldErrors.status}</FormHelperText>}
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <FormControl fullWidth error={!!fieldErrors.bucket}>
                <InputLabel>Bucket</InputLabel>
                <Select label="Bucket" value={form.bucket || ''}
                  onChange={(e) => { setForm({ ...form, bucket: e.target.value }); setFieldErrors((p) => { if (!p.bucket) return p; const n = { ...p }; delete n.bucket; return n; }); }}>
                  <MenuItem value="">— None —</MenuItem>
                  {(choices?.lead_buckets || []).map((s) => (
                    <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>
                  ))}
                </Select>
                {fieldErrors.bucket && <FormHelperText>{fieldErrors.bucket}</FormHelperText>}
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <FormControl fullWidth error={!!fieldErrors.assigned_employee_id || !!fieldErrors.assigned_employee}>
                <InputLabel>Assigned Employee</InputLabel>
                <Select label="Assigned Employee" value={form.assigned_employee_id}
                  onChange={(e) => { setForm({ ...form, assigned_employee_id: e.target.value }); setFieldErrors((p) => { if (!p.assigned_employee_id && !p.assigned_employee) return p; const n = { ...p }; delete n.assigned_employee_id; delete n.assigned_employee; return n; }); }}>
                  <MenuItem value="">— None —</MenuItem>
                  {users.map((u) => (
                    <MenuItem key={u.id} value={u.id}>{u.name}</MenuItem>
                  ))}
                </Select>
                {(fieldErrors.assigned_employee_id || fieldErrors.assigned_employee) && (
                  <FormHelperText>{fieldErrors.assigned_employee_id || fieldErrors.assigned_employee}</FormHelperText>
                )}
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextField fullWidth multiline rows={2} label="Remarks"
                value={form.remarks}
                onChange={(e) => { setForm({ ...form, remarks: e.target.value }); setFieldErrors((p) => { if (!p.remarks) return p; const n = { ...p }; delete n.remarks; return n; }); }}
                error={!!fieldErrors.remarks}
                helperText={fieldErrors.remarks} />
            </Grid>
          </Grid>

          {saveMutation.isError && !(saveMutation.error as any)?.response?.data?.has_duplicates && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {(() => {
                const errs = Object.values(fieldErrors);
                if (errs.length > 0) return errs.join(' • ');
                const rd = (saveMutation.error as any)?.response?.data;
                return rd?.detail || rd?.message || rd?.non_field_errors?.[0] || 'Save failed';
              })()}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCloseDialog}>Cancel</Button>
          <Button variant="contained" onClick={handleSubmit} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? 'Saving...' : editing ? 'Update' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* View Dialog */}
      <Dialog open={!!viewItem} onClose={() => setViewItem(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Lead Details</DialogTitle>
        {viewItem && (
          <DialogContent>
            <Grid container spacing={2} sx={{ mt: 0.5 }}>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Lead ID</Typography>
                <Typography variant="body1">{viewItem.code}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Name</Typography>
                <Typography variant="body1">{viewItem.name}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Mobile</Typography>
                <Typography variant="body1">{viewItem.mobile}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Email</Typography>
                <Typography variant="body1">{viewItem.email || '-'}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Budget</Typography>
                <Typography variant="body1">{viewItem.budget || '-'}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Preferred Area</Typography>
                <Typography variant="body1">{viewItem.preferred_area || '-'}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Property Requirement</Typography>
                <Typography variant="body1">{viewItem.property_requirement || '-'}</Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Lead Source</Typography>
                <Typography variant="body1">
                  {choices?.lead_sources.find((s) => s.value === viewItem.lead_source)?.label || viewItem.lead_source}
                </Typography>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Status</Typography>
                <Box sx={{ mt: 0.5 }}>
                  <Chip
                    label={choices?.lead_statuses.find((s) => s.value === viewItem.status)?.label || viewItem.status}
                    color={statusColors[viewItem.status] || 'default'}
                    size="small"
                  />
                </Box>
              </Grid>
              <Grid size={{ xs: 6 }}>
                <Typography variant="caption" color="text.secondary">Assigned To</Typography>
                <Typography variant="body1">{viewItem.assigned_employee?.name || '-'}</Typography>
              </Grid>
              {viewItem.remarks && (
                <Grid size={{ xs: 12 }}>
                  <Typography variant="caption" color="text.secondary">Remarks</Typography>
                  <Typography variant="body2">{viewItem.remarks}</Typography>
                </Grid>
              )}
            </Grid>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setViewItem(null)}>Close</Button>
          <Button variant="contained" onClick={() => { if (viewItem) { setViewItem(null); handleOpenEdit(viewItem); } }}>
            Edit
          </Button>
        </DialogActions>
      </Dialog>

      {/* Duplicate Lead Dialog */}
      <Dialog open={!!duplicates} onClose={() => setDuplicates(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ color: 'warning.main' }}>Client Already Exists</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            This client already exists in the CRM and is assigned to another employee:
          </Typography>
          {duplicates?.map((dup, idx) => (
            <Paper key={idx} variant="outlined" sx={{ p: 2, mb: 1.5 }}>
              <Grid container spacing={1}>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Lead ID</Typography>
                  <Typography variant="body2" fontWeight={600}>{dup.lead?.code}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Name</Typography>
                  <Typography variant="body2" fontWeight={600}>{dup.lead?.name}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Status</Typography>
                  <Typography variant="body2">{dup.lead?.status}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Assigned To</Typography>
                  <Typography variant="body2">{dup.lead?.assigned_employee?.name || '-'}</Typography>
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Matched Field</Typography>
                  <Chip label={dup.match_field} size="small" color="warning" />
                </Grid>
                <Grid size={{ xs: 6 }}>
                  <Typography variant="caption" color="text.secondary">Matched Value</Typography>
                  <Typography variant="body2" fontWeight={600}>{dup.match_value}</Typography>
                </Grid>
                {dup.lead?.last_follow_up_date && (
                  <Grid size={{ xs: 12 }}>
                    <Typography variant="caption" color="text.secondary">Last Follow-up</Typography>
                    <Typography variant="body2">{new Date(dup.lead.last_follow_up_date).toLocaleDateString()}</Typography>
                  </Grid>
                )}
              </Grid>
            </Paper>
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDuplicates(null)} variant="contained">Close</Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        title="Delete Lead?"
        message={deleteMutation.isError 
          ? ((deleteMutation.error as any)?.response?.data?.detail || 'Failed to delete lead')
          : "This action cannot be undone."
        }
        confirmLabel="Delete"
        severity="error"
        onConfirm={() => deleteId && deleteMutation.mutate(deleteId)}
        onCancel={() => { setDeleteId(null); deleteMutation.reset(); }}
      />
    </Box>
  );
};

export default LeadList;
