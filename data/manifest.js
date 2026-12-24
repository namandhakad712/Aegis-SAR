// AEGIS Evidence Archive manifest — generated from REAL artifacts. No synthetic values.
window.AEGIS_MANIFEST = {
 "mission": {
  "platform": "AEGIS-SAR",
  "subtitle": "Dual-band L+S FOPEN tip-and-cue detection \u2014 live record",
  "sensor": "NASA-ISRO NISAR L-band GCOV (ASF distribution)",
  "collection": "NISAR_L2_GCOV_V1 \u00b7 C3622241360-ASF",
  "crid": "P05036",
  "statusNote": "S-band (Bhoonidhi) is DNS-geo-gated from non-India egress \u2014 reported honestly as unreachable, never faked."
 },
 "rules": [
  {
   "id": "R1",
   "name": "Joint observation only",
   "detail": "isJointObservation must be true on both epochs"
  },
  {
   "id": "R2",
   "name": "One CRID per pair",
   "detail": "compositeReleaseId identical across the pair (P05036)"
  },
  {
   "id": "R3",
   "name": "Strict same-geometry subtraction",
   "detail": "same frame/segment/pass/polMode; ascending/descending never mixed"
  },
  {
   "id": "R4",
   "name": "Acquisition-mask discipline",
   "detail": "intersection of acquired strips; mask!=0; HHHH>0 liveness; low-SNR edge flags excluded"
  }
 ],
 "gates": [
  {
   "id": "G1",
   "name": "Geometry & mask",
   "detail": "co-located revisit grids, intersection windows, mask discipline"
  },
  {
   "id": "G2",
   "name": "Regional weather detrend",
   "detail": "2\u20134 km annulus background removal kills broad monsoon-regime patches"
  },
  {
   "id": "G3",
   "name": "Dual-period persistence",
   "detail": "candidate must re-lock in the NEXT independent pair (no shared epoch)"
  },
  {
   "id": "G4",
   "name": "Footprint / land-use exclusion",
   "detail": "OSM + WorldCover overlay pending live-source integration (honest status)"
  },
  {
   "id": "G5",
   "name": "Morphology & cross-orbit vote",
   "detail": "\u2265600 m\u00b2 clusters; ascending/descending confirmation vote pending overlap search"
  }
 ],
 "inventory": {
  "frame141": {
   "segments": [
    "004",
    "005",
    "006",
    "007",
    "008",
    "009",
    "010",
    "011",
    "012",
    "013",
    "014",
    "015",
    "016",
    "017",
    "018",
    "019",
    "020"
   ],
   "cycles": [
    "033",
    "034",
    "035",
    "036"
   ]
  },
  "cmrIndiaGranules": 2000,
  "gunwIndiaGranulesP1": 200
 },
 "cases": [
  {
   "id": "seg009_033035",
   "caseType": "REVISIT_PAIR",
   "region": "Ayeyarwady (Irrawaddy) river basin lowlands, Myanmar (between Mandalay and Yangon, ~100 km NNW of Yangon) (frame 141 A, segment 009)",
   "t0": {
    "granuleId": "NISAR_L2_PR_GCOV_033_141_A_009_4005_DHDH_A_20261021T231054_20261021T231059_P05036_N_P_J_001",
    "utc": "2026-10-21T23:10:54.000000000"
   },
   "t1": {
    "granuleId": "NISAR_L2_PR_GCOV_035_141_A_009_4005_DHDH_A_20261114T231055_20261114T231100_P05036_N_P_J_001",
    "utc": "2026-11-14T23:10:55.000000000"
   },
   "crid": "P05036",
   "revisitDays": 24,
   "jointObservation": true,
   "grid": {
    "rows": 3000,
    "cols": 3600,
    "pixelM": 10.0,
    "epsg": 32646
   },
   "validPixels": 10193679,
   "meanNumberOfLooks": 4.27,
   "robustStats": {
    "t0_hh_resid_median_dB": 0.092,
    "t0_hh_mad_dB": 0.8416,
    "t1_hh_resid_median_dB": 0.1012,
    "t1_hh_mad_dB": 0.6311,
    "t0_cpr_resid_median_dB": -0.0488,
    "t0_cpr_mad_dB": 0.7552,
    "t1_cpr_resid_median_dB": -0.0417,
    "t1_cpr_mad_dB": 0.6023
   },
   "physics": {
    "zStruct": "dZ_CPR + 0.5*dZ_HH, re-standardized by the difference field's own MAD (real-look adaptation)",
    "diffFieldMedianZ": -0.0751,
    "diffFieldMadZ": 0.5947,
    "annulus_m": [
     2000.0,
     4000.0
    ],
    "zFlag": 3.0,
    "minClusterArea_m2": 600.0
   },
   "flaggedClusters": [
    {
     "id": 6,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.02291,
     "lon": 95.68963,
     "mean_dHH_dB": 9.492,
     "mean_dCPR_dB": 1.27,
     "mean_Zstruct_std": 6.91
    },
    {
     "id": 512,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87711,
     "lon": 95.5729,
     "mean_dHH_dB": 1.538,
     "mean_dCPR_dB": 4.755,
     "mean_Zstruct_std": 6.35
    },
    {
     "id": 23,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01135,
     "lon": 95.67453,
     "mean_dHH_dB": 0.587,
     "mean_dCPR_dB": 4.844,
     "mean_Zstruct_std": 5.91
    },
    {
     "id": 440,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89492,
     "lon": 95.51805,
     "mean_dHH_dB": -2.579,
     "mean_dCPR_dB": 6.261,
     "mean_Zstruct_std": 5.72
    },
    {
     "id": 255,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9413,
     "lon": 95.49062,
     "mean_dHH_dB": -0.498,
     "mean_dCPR_dB": 5.092,
     "mean_Zstruct_std": 5.58
    },
    {
     "id": 378,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90856,
     "lon": 95.58636,
     "mean_dHH_dB": -1.181,
     "mean_dCPR_dB": 5.314,
     "mean_Zstruct_std": 5.44
    },
    {
     "id": 452,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89331,
     "lon": 95.57777,
     "mean_dHH_dB": -3.199,
     "mean_dCPR_dB": 6.317,
     "mean_Zstruct_std": 5.44
    },
    {
     "id": 518,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87622,
     "lon": 95.57195,
     "mean_dHH_dB": 1.279,
     "mean_dCPR_dB": 3.907,
     "mean_Zstruct_std": 5.24
    },
    {
     "id": 151,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96488,
     "lon": 95.56001,
     "mean_dHH_dB": -0.776,
     "mean_dCPR_dB": 4.922,
     "mean_Zstruct_std": 5.23
    },
    {
     "id": 53,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.99619,
     "lon": 95.58562,
     "mean_dHH_dB": -0.61,
     "mean_dCPR_dB": 4.823,
     "mean_Zstruct_std": 5.21
    },
    {
     "id": 372,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90948,
     "lon": 95.58544,
     "mean_dHH_dB": -1.184,
     "mean_dCPR_dB": 4.986,
     "mean_Zstruct_std": 5.07
    },
    {
     "id": 252,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.94214,
     "lon": 95.49623,
     "mean_dHH_dB": -1.174,
     "mean_dCPR_dB": 4.961,
     "mean_Zstruct_std": 5.05
    },
    {
     "id": 373,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90884,
     "lon": 95.60037,
     "mean_dHH_dB": -1.366,
     "mean_dCPR_dB": 5.05,
     "mean_Zstruct_std": 5.04
    },
    {
     "id": 415,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.90135,
     "lon": 95.52411,
     "mean_dHH_dB": -2.137,
     "mean_dCPR_dB": 5.418,
     "mean_Zstruct_std": 5.02
    },
    {
     "id": 107,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.97621,
     "lon": 95.57164,
     "mean_dHH_dB": -1.165,
     "mean_dCPR_dB": 4.833,
     "mean_Zstruct_std": 4.91
    },
    {
     "id": 402,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90387,
     "lon": 95.60124,
     "mean_dHH_dB": 0.146,
     "mean_dCPR_dB": 4.15,
     "mean_Zstruct_std": 4.88
    },
    {
     "id": 26,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 16.01015,
     "lon": 95.67694,
     "mean_dHH_dB": 0.99,
     "mean_dCPR_dB": 3.67,
     "mean_Zstruct_std": 4.81
    },
    {
     "id": 467,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.8895,
     "lon": 95.57147,
     "mean_dHH_dB": -2.638,
     "mean_dCPR_dB": 5.484,
     "mean_Zstruct_std": 4.81
    },
    {
     "id": 95,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97948,
     "lon": 95.50884,
     "mean_dHH_dB": 1.229,
     "mean_dCPR_dB": 3.547,
     "mean_Zstruct_std": 4.8
    },
    {
     "id": 292,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.92707,
     "lon": 95.54879,
     "mean_dHH_dB": -0.606,
     "mean_dCPR_dB": 4.448,
     "mean_Zstruct_std": 4.79
    },
    {
     "id": 297,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.92475,
     "lon": 95.51562,
     "mean_dHH_dB": -1.817,
     "mean_dCPR_dB": 5.043,
     "mean_Zstruct_std": 4.77
    },
    {
     "id": 516,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87677,
     "lon": 95.52529,
     "mean_dHH_dB": -1.768,
     "mean_dCPR_dB": 4.977,
     "mean_Zstruct_std": 4.73
    },
    {
     "id": 354,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91379,
     "lon": 95.6023,
     "mean_dHH_dB": -2.654,
     "mean_dCPR_dB": 5.407,
     "mean_Zstruct_std": 4.71
    },
    {
     "id": 508,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.878,
     "lon": 95.57384,
     "mean_dHH_dB": 0.149,
     "mean_dCPR_dB": 4.005,
     "mean_Zstruct_std": 4.71
    },
    {
     "id": 514,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.8767,
     "lon": 95.49169,
     "mean_dHH_dB": -3.361,
     "mean_dCPR_dB": 5.759,
     "mean_Zstruct_std": 4.71
    },
    {
     "id": 486,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88635,
     "lon": 95.47781,
     "mean_dHH_dB": -0.225,
     "mean_dCPR_dB": 4.171,
     "mean_Zstruct_std": 4.69
    },
    {
     "id": 423,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9003,
     "lon": 95.59746,
     "mean_dHH_dB": 1.418,
     "mean_dCPR_dB": 3.343,
     "mean_Zstruct_std": 4.68
    },
    {
     "id": 453,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89316,
     "lon": 95.51336,
     "mean_dHH_dB": -3.299,
     "mean_dCPR_dB": 5.688,
     "mean_Zstruct_std": 4.66
    },
    {
     "id": 30,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00773,
     "lon": 95.67542,
     "mean_dHH_dB": 0.302,
     "mean_dCPR_dB": 3.873,
     "mean_Zstruct_std": 4.65
    },
    {
     "id": 34,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00444,
     "lon": 95.64923,
     "mean_dHH_dB": -1.089,
     "mean_dCPR_dB": 4.517,
     "mean_Zstruct_std": 4.59
    },
    {
     "id": 50,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99677,
     "lon": 95.61177,
     "mean_dHH_dB": -3.557,
     "mean_dCPR_dB": 5.754,
     "mean_Zstruct_std": 4.59
    },
    {
     "id": 362,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91218,
     "lon": 95.58548,
     "mean_dHH_dB": -2.097,
     "mean_dCPR_dB": 5.009,
     "mean_Zstruct_std": 4.58
    },
    {
     "id": 489,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.8849,
     "lon": 95.48619,
     "mean_dHH_dB": -1.674,
     "mean_dCPR_dB": 4.795,
     "mean_Zstruct_std": 4.57
    },
    {
     "id": 170,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.96045,
     "lon": 95.57554,
     "mean_dHH_dB": -0.581,
     "mean_dCPR_dB": 4.222,
     "mean_Zstruct_std": 4.54
    },
    {
     "id": 211,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.95313,
     "lon": 95.48377,
     "mean_dHH_dB": -4.201,
     "mean_dCPR_dB": 6.03,
     "mean_Zstruct_std": 4.54
    },
    {
     "id": 46,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.99755,
     "lon": 95.65156,
     "mean_dHH_dB": -2.663,
     "mean_dCPR_dB": 5.251,
     "mean_Zstruct_std": 4.53
    },
    {
     "id": 293,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.92556,
     "lon": 95.53935,
     "mean_dHH_dB": -1.719,
     "mean_dCPR_dB": 4.78,
     "mean_Zstruct_std": 4.53
    },
    {
     "id": 393,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90573,
     "lon": 95.52005,
     "mean_dHH_dB": -0.555,
     "mean_dCPR_dB": 4.185,
     "mean_Zstruct_std": 4.52
    },
    {
     "id": 119,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97331,
     "lon": 95.53444,
     "mean_dHH_dB": -0.717,
     "mean_dCPR_dB": 4.261,
     "mean_Zstruct_std": 4.51
    },
    {
     "id": 275,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93157,
     "lon": 95.47276,
     "mean_dHH_dB": -0.059,
     "mean_dCPR_dB": 3.904,
     "mean_Zstruct_std": 4.48
    },
    {
     "id": 272,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.93109,
     "lon": 95.5607,
     "mean_dHH_dB": -1.706,
     "mean_dCPR_dB": 4.717,
     "mean_Zstruct_std": 4.47
    },
    {
     "id": 416,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90187,
     "lon": 95.54147,
     "mean_dHH_dB": -3.781,
     "mean_dCPR_dB": 5.735,
     "mean_Zstruct_std": 4.45
    },
    {
     "id": 4,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 16.02376,
     "lon": 95.69384,
     "mean_dHH_dB": 4.781,
     "mean_dCPR_dB": 1.447,
     "mean_Zstruct_std": 4.44
    },
    {
     "id": 52,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99626,
     "lon": 95.57908,
     "mean_dHH_dB": -2.273,
     "mean_dCPR_dB": 4.975,
     "mean_Zstruct_std": 4.44
    },
    {
     "id": 74,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.98812,
     "lon": 95.58038,
     "mean_dHH_dB": -0.343,
     "mean_dCPR_dB": 3.993,
     "mean_Zstruct_std": 4.42
    },
    {
     "id": 236,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.94573,
     "lon": 95.5747,
     "mean_dHH_dB": -1.178,
     "mean_dCPR_dB": 4.414,
     "mean_Zstruct_std": 4.42
    },
    {
     "id": 267,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.93559,
     "lon": 95.47655,
     "mean_dHH_dB": -2.276,
     "mean_dCPR_dB": 4.958,
     "mean_Zstruct_std": 4.42
    },
    {
     "id": 124,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97123,
     "lon": 95.55729,
     "mean_dHH_dB": -3.745,
     "mean_dCPR_dB": 5.687,
     "mean_Zstruct_std": 4.41
    },
    {
     "id": 133,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9687,
     "lon": 95.54232,
     "mean_dHH_dB": -1.186,
     "mean_dCPR_dB": 4.406,
     "mean_Zstruct_std": 4.41
    },
    {
     "id": 507,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.8789,
     "lon": 95.49732,
     "mean_dHH_dB": -3.12,
     "mean_dCPR_dB": 5.362,
     "mean_Zstruct_std": 4.4
    },
    {
     "id": 78,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9851,
     "lon": 95.53038,
     "mean_dHH_dB": -1.246,
     "mean_dCPR_dB": 4.415,
     "mean_Zstruct_std": 4.39
    },
    {
     "id": 247,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94413,
     "lon": 95.48039,
     "mean_dHH_dB": -0.295,
     "mean_dCPR_dB": 3.944,
     "mean_Zstruct_std": 4.39
    },
    {
     "id": 517,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87637,
     "lon": 95.55889,
     "mean_dHH_dB": 0.441,
     "mean_dCPR_dB": 3.568,
     "mean_Zstruct_std": 4.38
    },
    {
     "id": 19,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 16.01427,
     "lon": 95.68699,
     "mean_dHH_dB": 1.491,
     "mean_dCPR_dB": 3.028,
     "mean_Zstruct_std": 4.37
    },
    {
     "id": 391,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.9056,
     "lon": 95.56234,
     "mean_dHH_dB": -0.501,
     "mean_dCPR_dB": 4.004,
     "mean_Zstruct_std": 4.34
    },
    {
     "id": 437,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.89512,
     "lon": 95.5623,
     "mean_dHH_dB": -3.691,
     "mean_dCPR_dB": 5.599,
     "mean_Zstruct_std": 4.34
    },
    {
     "id": 186,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.95719,
     "lon": 95.57634,
     "mean_dHH_dB": -2.173,
     "mean_dCPR_dB": 4.816,
     "mean_Zstruct_std": 4.32
    },
    {
     "id": 451,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.8927,
     "lon": 95.56843,
     "mean_dHH_dB": -2.044,
     "mean_dCPR_dB": 4.755,
     "mean_Zstruct_std": 4.32
    },
    {
     "id": 222,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.94912,
     "lon": 95.51733,
     "mean_dHH_dB": -2.126,
     "mean_dCPR_dB": 4.775,
     "mean_Zstruct_std": 4.3
    },
    {
     "id": 276,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93135,
     "lon": 95.49237,
     "mean_dHH_dB": -0.531,
     "mean_dCPR_dB": 3.982,
     "mean_Zstruct_std": 4.3
    },
    {
     "id": 426,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90025,
     "lon": 95.52559,
     "mean_dHH_dB": -0.838,
     "mean_dCPR_dB": 4.127,
     "mean_Zstruct_std": 4.29
    },
    {
     "id": 5,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.02373,
     "lon": 95.69618,
     "mean_dHH_dB": 3.625,
     "mean_dCPR_dB": 1.869,
     "mean_Zstruct_std": 4.26
    },
    {
     "id": 45,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.99694,
     "lon": 95.63512,
     "mean_dHH_dB": -1.891,
     "mean_dCPR_dB": 4.627,
     "mean_Zstruct_std": 4.26
    },
    {
     "id": 71,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.98814,
     "lon": 95.60849,
     "mean_dHH_dB": 1.174,
     "mean_dCPR_dB": 3.094,
     "mean_Zstruct_std": 4.26
    },
    {
     "id": 64,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.98987,
     "lon": 95.62196,
     "mean_dHH_dB": -0.197,
     "mean_dCPR_dB": 3.769,
     "mean_Zstruct_std": 4.25
    },
    {
     "id": 268,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93598,
     "lon": 95.48215,
     "mean_dHH_dB": -0.987,
     "mean_dCPR_dB": 4.166,
     "mean_Zstruct_std": 4.25
    },
    {
     "id": 76,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.98476,
     "lon": 95.6119,
     "mean_dHH_dB": 1.162,
     "mean_dCPR_dB": 3.081,
     "mean_Zstruct_std": 4.24
    },
    {
     "id": 314,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92202,
     "lon": 95.594,
     "mean_dHH_dB": -1.881,
     "mean_dCPR_dB": 4.601,
     "mean_Zstruct_std": 4.24
    },
    {
     "id": 367,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91143,
     "lon": 95.49585,
     "mean_dHH_dB": -1.929,
     "mean_dCPR_dB": 4.626,
     "mean_Zstruct_std": 4.24
    },
    {
     "id": 17,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 16.01597,
     "lon": 95.6886,
     "mean_dHH_dB": 1.485,
     "mean_dCPR_dB": 2.91,
     "mean_Zstruct_std": 4.23
    },
    {
     "id": 40,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 16.00154,
     "lon": 95.6505,
     "mean_dHH_dB": -2.118,
     "mean_dCPR_dB": 4.712,
     "mean_Zstruct_std": 4.23
    },
    {
     "id": 194,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.95598,
     "lon": 95.4867,
     "mean_dHH_dB": -2.06,
     "mean_dCPR_dB": 4.684,
     "mean_Zstruct_std": 4.23
    },
    {
     "id": 258,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93962,
     "lon": 95.6325,
     "mean_dHH_dB": 1.731,
     "mean_dCPR_dB": 2.78,
     "mean_Zstruct_std": 4.22
    },
    {
     "id": 61,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.99144,
     "lon": 95.60423,
     "mean_dHH_dB": -1.812,
     "mean_dCPR_dB": 4.546,
     "mean_Zstruct_std": 4.21
    },
    {
     "id": 72,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98853,
     "lon": 95.62101,
     "mean_dHH_dB": 0.206,
     "mean_dCPR_dB": 3.526,
     "mean_Zstruct_std": 4.2
    },
    {
     "id": 428,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.8994,
     "lon": 95.48992,
     "mean_dHH_dB": -2.977,
     "mean_dCPR_dB": 5.113,
     "mean_Zstruct_std": 4.2
    },
    {
     "id": 173,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96091,
     "lon": 95.51327,
     "mean_dHH_dB": -2.066,
     "mean_dCPR_dB": 4.656,
     "mean_Zstruct_std": 4.19
    },
    {
     "id": 533,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.8721,
     "lon": 95.5383,
     "mean_dHH_dB": -1.632,
     "mean_dCPR_dB": 4.434,
     "mean_Zstruct_std": 4.19
    },
    {
     "id": 308,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.92291,
     "lon": 95.57973,
     "mean_dHH_dB": -1.809,
     "mean_dCPR_dB": 4.511,
     "mean_Zstruct_std": 4.18
    },
    {
     "id": 381,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.90849,
     "lon": 95.50021,
     "mean_dHH_dB": -3.654,
     "mean_dCPR_dB": 5.437,
     "mean_Zstruct_std": 4.18
    },
    {
     "id": 548,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.86822,
     "lon": 95.48319,
     "mean_dHH_dB": -3.479,
     "mean_dCPR_dB": 5.349,
     "mean_Zstruct_std": 4.18
    },
    {
     "id": 413,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90233,
     "lon": 95.57835,
     "mean_dHH_dB": -0.507,
     "mean_dCPR_dB": 3.844,
     "mean_Zstruct_std": 4.16
    },
    {
     "id": 269,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93411,
     "lon": 95.48773,
     "mean_dHH_dB": -0.416,
     "mean_dCPR_dB": 3.796,
     "mean_Zstruct_std": 4.15
    },
    {
     "id": 141,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96758,
     "lon": 95.48348,
     "mean_dHH_dB": -0.565,
     "mean_dCPR_dB": 3.858,
     "mean_Zstruct_std": 4.14
    },
    {
     "id": 238,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94595,
     "lon": 95.47948,
     "mean_dHH_dB": -1.974,
     "mean_dCPR_dB": 4.556,
     "mean_Zstruct_std": 4.13
    },
    {
     "id": 339,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.91706,
     "lon": 95.58582,
     "mean_dHH_dB": -0.076,
     "mean_dCPR_dB": 3.604,
     "mean_Zstruct_std": 4.13
    },
    {
     "id": 342,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91679,
     "lon": 95.57807,
     "mean_dHH_dB": 0.262,
     "mean_dCPR_dB": 3.433,
     "mean_Zstruct_std": 4.13
    },
    {
     "id": 353,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91387,
     "lon": 95.59577,
     "mean_dHH_dB": -0.903,
     "mean_dCPR_dB": 4.02,
     "mean_Zstruct_std": 4.13
    },
    {
     "id": 97,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97828,
     "lon": 95.60967,
     "mean_dHH_dB": 5.357,
     "mean_dCPR_dB": 0.879,
     "mean_Zstruct_std": 4.12
    },
    {
     "id": 128,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.96909,
     "lon": 95.54008,
     "mean_dHH_dB": -1.18,
     "mean_dCPR_dB": 4.15,
     "mean_Zstruct_std": 4.12
    },
    {
     "id": 28,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00998,
     "lon": 95.63996,
     "mean_dHH_dB": -0.488,
     "mean_dCPR_dB": 3.797,
     "mean_Zstruct_std": 4.11
    },
    {
     "id": 149,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.96512,
     "lon": 95.57775,
     "mean_dHH_dB": 0.508,
     "mean_dCPR_dB": 3.295,
     "mean_Zstruct_std": 4.11
    },
    {
     "id": 257,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93987,
     "lon": 95.61197,
     "mean_dHH_dB": 0.382,
     "mean_dCPR_dB": 3.359,
     "mean_Zstruct_std": 4.11
    },
    {
     "id": 271,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93195,
     "lon": 95.59413,
     "mean_dHH_dB": -1.373,
     "mean_dCPR_dB": 4.217,
     "mean_Zstruct_std": 4.09
    },
    {
     "id": 218,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.94963,
     "lon": 95.61116,
     "mean_dHH_dB": -5.118,
     "mean_dCPR_dB": 6.069,
     "mean_Zstruct_std": 4.07
    },
    {
     "id": 296,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.92526,
     "lon": 95.50312,
     "mean_dHH_dB": -4.049,
     "mean_dCPR_dB": 5.534,
     "mean_Zstruct_std": 4.07
    },
    {
     "id": 485,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88572,
     "lon": 95.56236,
     "mean_dHH_dB": -3.309,
     "mean_dCPR_dB": 5.164,
     "mean_Zstruct_std": 4.07
    },
    {
     "id": 233,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94752,
     "lon": 95.50004,
     "mean_dHH_dB": -2.53,
     "mean_dCPR_dB": 4.77,
     "mean_Zstruct_std": 4.06
    },
    {
     "id": 460,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89148,
     "lon": 95.57961,
     "mean_dHH_dB": 2.043,
     "mean_dCPR_dB": 2.483,
     "mean_Zstruct_std": 4.06
    },
    {
     "id": 198,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95609,
     "lon": 95.53936,
     "mean_dHH_dB": -0.34,
     "mean_dCPR_dB": 3.666,
     "mean_Zstruct_std": 4.05
    },
    {
     "id": 547,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.86828,
     "lon": 95.47806,
     "mean_dHH_dB": -2.189,
     "mean_dCPR_dB": 4.589,
     "mean_Zstruct_std": 4.05
    },
    {
     "id": 368,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.91022,
     "lon": 95.56809,
     "mean_dHH_dB": -0.275,
     "mean_dCPR_dB": 3.622,
     "mean_Zstruct_std": 4.04
    },
    {
     "id": 385,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.90665,
     "lon": 95.57999,
     "mean_dHH_dB": -2.039,
     "mean_dCPR_dB": 4.501,
     "mean_Zstruct_std": 4.03
    },
    {
     "id": 395,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90497,
     "lon": 95.58445,
     "mean_dHH_dB": -1.991,
     "mean_dCPR_dB": 4.473,
     "mean_Zstruct_std": 4.03
    },
    {
     "id": 450,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89347,
     "lon": 95.56377,
     "mean_dHH_dB": -1.21,
     "mean_dCPR_dB": 4.08,
     "mean_Zstruct_std": 4.03
    },
    {
     "id": 455,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89237,
     "lon": 95.50402,
     "mean_dHH_dB": -2.821,
     "mean_dCPR_dB": 4.891,
     "mean_Zstruct_std": 4.03
    },
    {
     "id": 333,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91928,
     "lon": 95.52022,
     "mean_dHH_dB": -2.194,
     "mean_dCPR_dB": 4.555,
     "mean_Zstruct_std": 4.01
    },
    {
     "id": 448,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.89262,
     "lon": 95.54434,
     "mean_dHH_dB": -2.801,
     "mean_dCPR_dB": 4.858,
     "mean_Zstruct_std": 4.01
    },
    {
     "id": 109,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97569,
     "lon": 95.63671,
     "mean_dHH_dB": -1.414,
     "mean_dCPR_dB": 4.16,
     "mean_Zstruct_std": 4.0
    },
    {
     "id": 281,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9296,
     "lon": 95.56423,
     "mean_dHH_dB": -0.731,
     "mean_dCPR_dB": 3.81,
     "mean_Zstruct_std": 3.99
    },
    {
     "id": 350,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.91451,
     "lon": 95.58756,
     "mean_dHH_dB": -0.914,
     "mean_dCPR_dB": 3.873,
     "mean_Zstruct_std": 3.96
    },
    {
     "id": 479,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.88618,
     "lon": 95.58458,
     "mean_dHH_dB": 0.983,
     "mean_dCPR_dB": 2.923,
     "mean_Zstruct_std": 3.96
    },
    {
     "id": 77,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.98485,
     "lon": 95.62656,
     "mean_dHH_dB": -0.865,
     "mean_dCPR_dB": 3.842,
     "mean_Zstruct_std": 3.95
    },
    {
     "id": 387,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90706,
     "lon": 95.56067,
     "mean_dHH_dB": -0.23,
     "mean_dCPR_dB": 3.521,
     "mean_Zstruct_std": 3.95
    },
    {
     "id": 419,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90141,
     "lon": 95.57974,
     "mean_dHH_dB": -2.086,
     "mean_dCPR_dB": 4.455,
     "mean_Zstruct_std": 3.95
    },
    {
     "id": 420,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90141,
     "lon": 95.5032,
     "mean_dHH_dB": -2.737,
     "mean_dCPR_dB": 4.771,
     "mean_Zstruct_std": 3.94
    },
    {
     "id": 225,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.94758,
     "lon": 95.49443,
     "mean_dHH_dB": -2.213,
     "mean_dCPR_dB": 4.499,
     "mean_Zstruct_std": 3.93
    },
    {
     "id": 242,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.9448,
     "lon": 95.57702,
     "mean_dHH_dB": -1.428,
     "mean_dCPR_dB": 4.108,
     "mean_Zstruct_std": 3.93
    },
    {
     "id": 375,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.9079,
     "lon": 95.52755,
     "mean_dHH_dB": -2.816,
     "mean_dCPR_dB": 4.786,
     "mean_Zstruct_std": 3.92
    },
    {
     "id": 205,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.95205,
     "lon": 95.63519,
     "mean_dHH_dB": -0.399,
     "mean_dCPR_dB": 3.575,
     "mean_Zstruct_std": 3.91
    },
    {
     "id": 195,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.95622,
     "lon": 95.48987,
     "mean_dHH_dB": -3.243,
     "mean_dCPR_dB": 4.988,
     "mean_Zstruct_std": 3.9
    },
    {
     "id": 291,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92772,
     "lon": 95.49326,
     "mean_dHH_dB": -0.229,
     "mean_dCPR_dB": 3.482,
     "mean_Zstruct_std": 3.9
    },
    {
     "id": 337,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.91815,
     "lon": 95.53935,
     "mean_dHH_dB": -3.733,
     "mean_dCPR_dB": 5.231,
     "mean_Zstruct_std": 3.9
    },
    {
     "id": 515,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.87662,
     "lon": 95.49916,
     "mean_dHH_dB": -2.843,
     "mean_dCPR_dB": 4.789,
     "mean_Zstruct_std": 3.9
    },
    {
     "id": 471,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.88823,
     "lon": 95.5105,
     "mean_dHH_dB": -0.965,
     "mean_dCPR_dB": 3.825,
     "mean_Zstruct_std": 3.88
    },
    {
     "id": 491,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88433,
     "lon": 95.57299,
     "mean_dHH_dB": -2.939,
     "mean_dCPR_dB": 4.812,
     "mean_Zstruct_std": 3.88
    },
    {
     "id": 63,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99062,
     "lon": 95.67146,
     "mean_dHH_dB": 0.486,
     "mean_dCPR_dB": 3.096,
     "mean_Zstruct_std": 3.87
    },
    {
     "id": 188,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95761,
     "lon": 95.48615,
     "mean_dHH_dB": -1.35,
     "mean_dCPR_dB": 4.014,
     "mean_Zstruct_std": 3.87
    },
    {
     "id": 221,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.94926,
     "lon": 95.48979,
     "mean_dHH_dB": -1.055,
     "mean_dCPR_dB": 3.868,
     "mean_Zstruct_std": 3.87
    },
    {
     "id": 274,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.9306,
     "lon": 95.58627,
     "mean_dHH_dB": -1.81,
     "mean_dCPR_dB": 4.244,
     "mean_Zstruct_std": 3.87
    },
    {
     "id": 39,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 16.00228,
     "lon": 95.64173,
     "mean_dHH_dB": -2.781,
     "mean_dCPR_dB": 4.718,
     "mean_Zstruct_std": 3.86
    },
    {
     "id": 388,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90695,
     "lon": 95.49253,
     "mean_dHH_dB": -2.081,
     "mean_dCPR_dB": 4.37,
     "mean_Zstruct_std": 3.86
    },
    {
     "id": 251,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.9418,
     "lon": 95.60126,
     "mean_dHH_dB": -0.129,
     "mean_dCPR_dB": 3.382,
     "mean_Zstruct_std": 3.85
    },
    {
     "id": 363,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91179,
     "lon": 95.54253,
     "mean_dHH_dB": -3.277,
     "mean_dCPR_dB": 4.961,
     "mean_Zstruct_std": 3.85
    },
    {
     "id": 464,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.89054,
     "lon": 95.50633,
     "mean_dHH_dB": 0.807,
     "mean_dCPR_dB": 2.914,
     "mean_Zstruct_std": 3.85
    },
    {
     "id": 511,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87723,
     "lon": 95.56263,
     "mean_dHH_dB": 0.764,
     "mean_dCPR_dB": 2.939,
     "mean_Zstruct_std": 3.85
    },
    {
     "id": 493,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.88389,
     "lon": 95.47937,
     "mean_dHH_dB": -1.18,
     "mean_dCPR_dB": 3.898,
     "mean_Zstruct_std": 3.84
    },
    {
     "id": 69,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.98925,
     "lon": 95.63642,
     "mean_dHH_dB": -0.207,
     "mean_dCPR_dB": 3.404,
     "mean_Zstruct_std": 3.83
    },
    {
     "id": 92,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.97904,
     "lon": 95.62182,
     "mean_dHH_dB": -0.707,
     "mean_dCPR_dB": 3.653,
     "mean_Zstruct_std": 3.83
    },
    {
     "id": 390,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90629,
     "lon": 95.54946,
     "mean_dHH_dB": -1.943,
     "mean_dCPR_dB": 4.265,
     "mean_Zstruct_std": 3.82
    },
    {
     "id": 43,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 16.0004,
     "lon": 95.6404,
     "mean_dHH_dB": -2.394,
     "mean_dCPR_dB": 4.482,
     "mean_Zstruct_std": 3.81
    },
    {
     "id": 302,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.92299,
     "lon": 95.58795,
     "mean_dHH_dB": -0.623,
     "mean_dCPR_dB": 3.594,
     "mean_Zstruct_std": 3.81
    },
    {
     "id": 399,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90443,
     "lon": 95.55364,
     "mean_dHH_dB": -1.925,
     "mean_dCPR_dB": 4.244,
     "mean_Zstruct_std": 3.81
    },
    {
     "id": 111,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97511,
     "lon": 95.57321,
     "mean_dHH_dB": -1.948,
     "mean_dCPR_dB": 4.246,
     "mean_Zstruct_std": 3.8
    },
    {
     "id": 214,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.9518,
     "lon": 95.49663,
     "mean_dHH_dB": -2.051,
     "mean_dCPR_dB": 4.3,
     "mean_Zstruct_std": 3.8
    },
    {
     "id": 329,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9201,
     "lon": 95.5277,
     "mean_dHH_dB": -0.829,
     "mean_dCPR_dB": 3.686,
     "mean_Zstruct_std": 3.8
    },
    {
     "id": 360,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91296,
     "lon": 95.52014,
     "mean_dHH_dB": -3.283,
     "mean_dCPR_dB": 4.918,
     "mean_Zstruct_std": 3.8
    },
    {
     "id": 155,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96443,
     "lon": 95.59735,
     "mean_dHH_dB": -2.317,
     "mean_dCPR_dB": 4.417,
     "mean_Zstruct_std": 3.78
    },
    {
     "id": 227,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94812,
     "lon": 95.52618,
     "mean_dHH_dB": -2.746,
     "mean_dCPR_dB": 4.628,
     "mean_Zstruct_std": 3.78
    },
    {
     "id": 544,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.86811,
     "lon": 95.52388,
     "mean_dHH_dB": -4.149,
     "mean_dCPR_dB": 5.333,
     "mean_Zstruct_std": 3.78
    },
    {
     "id": 384,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90789,
     "lon": 95.56675,
     "mean_dHH_dB": -2.269,
     "mean_dCPR_dB": 4.383,
     "mean_Zstruct_std": 3.77
    },
    {
     "id": 219,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95028,
     "lon": 95.4954,
     "mean_dHH_dB": -1.946,
     "mean_dCPR_dB": 4.209,
     "mean_Zstruct_std": 3.76
    },
    {
     "id": 286,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92871,
     "lon": 95.4858,
     "mean_dHH_dB": -1.078,
     "mean_dCPR_dB": 3.778,
     "mean_Zstruct_std": 3.76
    },
    {
     "id": 414,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.90194,
     "lon": 95.48864,
     "mean_dHH_dB": -3.364,
     "mean_dCPR_dB": 4.924,
     "mean_Zstruct_std": 3.76
    },
    {
     "id": 524,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87533,
     "lon": 95.57007,
     "mean_dHH_dB": 1.233,
     "mean_dCPR_dB": 2.622,
     "mean_Zstruct_std": 3.76
    },
    {
     "id": 57,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.99408,
     "lon": 95.64722,
     "mean_dHH_dB": -2.117,
     "mean_dCPR_dB": 4.291,
     "mean_Zstruct_std": 3.75
    },
    {
     "id": 127,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97013,
     "lon": 95.49705,
     "mean_dHH_dB": -2.877,
     "mean_dCPR_dB": 4.671,
     "mean_Zstruct_std": 3.75
    },
    {
     "id": 327,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.91985,
     "lon": 95.50184,
     "mean_dHH_dB": -2.281,
     "mean_dCPR_dB": 4.374,
     "mean_Zstruct_std": 3.75
    },
    {
     "id": 347,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91552,
     "lon": 95.53231,
     "mean_dHH_dB": -0.01,
     "mean_dCPR_dB": 3.237,
     "mean_Zstruct_std": 3.75
    },
    {
     "id": 439,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89497,
     "lon": 95.51339,
     "mean_dHH_dB": -1.807,
     "mean_dCPR_dB": 4.136,
     "mean_Zstruct_std": 3.75
    },
    {
     "id": 262,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93878,
     "lon": 95.55221,
     "mean_dHH_dB": -1.087,
     "mean_dCPR_dB": 3.756,
     "mean_Zstruct_std": 3.73
    },
    {
     "id": 510,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.877,
     "lon": 95.54396,
     "mean_dHH_dB": -1.605,
     "mean_dCPR_dB": 4.014,
     "mean_Zstruct_std": 3.73
    },
    {
     "id": 22,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 16.01208,
     "lon": 95.68874,
     "mean_dHH_dB": 4.537,
     "mean_dCPR_dB": 0.94,
     "mean_Zstruct_std": 3.72
    },
    {
     "id": 70,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98901,
     "lon": 95.58179,
     "mean_dHH_dB": -1.356,
     "mean_dCPR_dB": 3.883,
     "mean_Zstruct_std": 3.72
    },
    {
     "id": 79,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98415,
     "lon": 95.60974,
     "mean_dHH_dB": -0.474,
     "mean_dCPR_dB": 3.444,
     "mean_Zstruct_std": 3.72
    },
    {
     "id": 178,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9597,
     "lon": 95.5394,
     "mean_dHH_dB": -1.756,
     "mean_dCPR_dB": 4.073,
     "mean_Zstruct_std": 3.71
    },
    {
     "id": 181,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.9586,
     "lon": 95.51791,
     "mean_dHH_dB": -1.81,
     "mean_dCPR_dB": 4.102,
     "mean_Zstruct_std": 3.71
    },
    {
     "id": 206,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.95305,
     "lon": 95.51336,
     "mean_dHH_dB": -3.227,
     "mean_dCPR_dB": 4.809,
     "mean_Zstruct_std": 3.71
    },
    {
     "id": 283,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92918,
     "lon": 95.52315,
     "mean_dHH_dB": -0.488,
     "mean_dCPR_dB": 3.437,
     "mean_Zstruct_std": 3.71
    },
    {
     "id": 16,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01662,
     "lon": 95.68674,
     "mean_dHH_dB": -0.228,
     "mean_dCPR_dB": 3.304,
     "mean_Zstruct_std": 3.7
    },
    {
     "id": 101,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.97698,
     "lon": 95.62029,
     "mean_dHH_dB": 1.059,
     "mean_dCPR_dB": 2.655,
     "mean_Zstruct_std": 3.7
    },
    {
     "id": 285,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92831,
     "lon": 95.59688,
     "mean_dHH_dB": -2.444,
     "mean_dCPR_dB": 4.405,
     "mean_Zstruct_std": 3.7
    },
    {
     "id": 461,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89138,
     "lon": 95.51147,
     "mean_dHH_dB": -2.494,
     "mean_dCPR_dB": 4.431,
     "mean_Zstruct_std": 3.7
    },
    {
     "id": 509,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87802,
     "lon": 95.49544,
     "mean_dHH_dB": -2.414,
     "mean_dCPR_dB": 4.391,
     "mean_Zstruct_std": 3.7
    },
    {
     "id": 44,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.99816,
     "lon": 95.60899,
     "mean_dHH_dB": -0.113,
     "mean_dCPR_dB": 3.239,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 62,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99108,
     "lon": 95.63411,
     "mean_dHH_dB": -2.458,
     "mean_dCPR_dB": 4.411,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 135,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.96767,
     "lon": 95.57592,
     "mean_dHH_dB": -1.715,
     "mean_dCPR_dB": 4.033,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 213,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95236,
     "lon": 95.54958,
     "mean_dHH_dB": -0.034,
     "mean_dCPR_dB": 3.193,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 326,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92086,
     "lon": 95.53985,
     "mean_dHH_dB": 0.635,
     "mean_dCPR_dB": 2.861,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 405,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90394,
     "lon": 95.5191,
     "mean_dHH_dB": -0.708,
     "mean_dCPR_dB": 3.534,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 422,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90095,
     "lon": 95.54286,
     "mean_dHH_dB": -1.38,
     "mean_dCPR_dB": 3.869,
     "mean_Zstruct_std": 3.69
    },
    {
     "id": 100,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9783,
     "lon": 95.57045,
     "mean_dHH_dB": -1.039,
     "mean_dCPR_dB": 3.686,
     "mean_Zstruct_std": 3.68
    },
    {
     "id": 117,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97407,
     "lon": 95.54659,
     "mean_dHH_dB": -1.69,
     "mean_dCPR_dB": 4.012,
     "mean_Zstruct_std": 3.68
    },
    {
     "id": 490,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88512,
     "lon": 95.5058,
     "mean_dHH_dB": -1.06,
     "mean_dCPR_dB": 3.701,
     "mean_Zstruct_std": 3.68
    },
    {
     "id": 191,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.95647,
     "lon": 95.52199,
     "mean_dHH_dB": -1.063,
     "mean_dCPR_dB": 3.688,
     "mean_Zstruct_std": 3.67
    },
    {
     "id": 212,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9527,
     "lon": 95.52064,
     "mean_dHH_dB": -1.389,
     "mean_dCPR_dB": 3.859,
     "mean_Zstruct_std": 3.67
    },
    {
     "id": 338,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91767,
     "lon": 95.57995,
     "mean_dHH_dB": -0.631,
     "mean_dCPR_dB": 3.475,
     "mean_Zstruct_std": 3.67
    },
    {
     "id": 108,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97642,
     "lon": 95.57696,
     "mean_dHH_dB": -1.806,
     "mean_dCPR_dB": 4.051,
     "mean_Zstruct_std": 3.66
    },
    {
     "id": 18,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01573,
     "lon": 95.6858,
     "mean_dHH_dB": 0.443,
     "mean_dCPR_dB": 2.924,
     "mean_Zstruct_std": 3.65
    },
    {
     "id": 21,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01302,
     "lon": 95.68576,
     "mean_dHH_dB": 1.086,
     "mean_dCPR_dB": 2.603,
     "mean_Zstruct_std": 3.65
    },
    {
     "id": 209,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.95183,
     "lon": 95.59383,
     "mean_dHH_dB": -1.596,
     "mean_dCPR_dB": 3.943,
     "mean_Zstruct_std": 3.65
    },
    {
     "id": 436,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89522,
     "lon": 95.54634,
     "mean_dHH_dB": -0.432,
     "mean_dCPR_dB": 3.357,
     "mean_Zstruct_std": 3.65
    },
    {
     "id": 14,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01776,
     "lon": 95.66808,
     "mean_dHH_dB": 3.141,
     "mean_dCPR_dB": 1.568,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 49,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.99738,
     "lon": 95.61421,
     "mean_dHH_dB": -0.383,
     "mean_dCPR_dB": 3.324,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 129,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96944,
     "lon": 95.55633,
     "mean_dHH_dB": -1.464,
     "mean_dCPR_dB": 3.869,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 301,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92481,
     "lon": 95.51096,
     "mean_dHH_dB": -2.574,
     "mean_dCPR_dB": 4.425,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 427,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89961,
     "lon": 95.57971,
     "mean_dHH_dB": 0.815,
     "mean_dCPR_dB": 2.727,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 431,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89842,
     "lon": 95.50437,
     "mean_dHH_dB": -1.897,
     "mean_dCPR_dB": 4.084,
     "mean_Zstruct_std": 3.64
    },
    {
     "id": 429,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89903,
     "lon": 95.55264,
     "mean_dHH_dB": -0.404,
     "mean_dCPR_dB": 3.33,
     "mean_Zstruct_std": 3.63
    },
    {
     "id": 459,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89124,
     "lon": 95.57737,
     "mean_dHH_dB": -1.089,
     "mean_dCPR_dB": 3.671,
     "mean_Zstruct_std": 3.63
    },
    {
     "id": 58,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99454,
     "lon": 95.57253,
     "mean_dHH_dB": 1.69,
     "mean_dCPR_dB": 2.27,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 137,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.96793,
     "lon": 95.5311,
     "mean_dHH_dB": -0.508,
     "mean_dCPR_dB": 3.374,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 202,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.95424,
     "lon": 95.49694,
     "mean_dHH_dB": -0.564,
     "mean_dCPR_dB": 3.401,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 318,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.92153,
     "lon": 95.53668,
     "mean_dHH_dB": -2.415,
     "mean_dCPR_dB": 4.324,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 425,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.89904,
     "lon": 95.52072,
     "mean_dHH_dB": -0.534,
     "mean_dCPR_dB": 3.387,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 463,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88972,
     "lon": 95.57586,
     "mean_dHH_dB": -3.132,
     "mean_dCPR_dB": 4.685,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 477,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.8872,
     "lon": 95.51385,
     "mean_dHH_dB": -0.74,
     "mean_dCPR_dB": 3.483,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 494,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88409,
     "lon": 95.51698,
     "mean_dHH_dB": -1.904,
     "mean_dCPR_dB": 4.066,
     "mean_Zstruct_std": 3.62
    },
    {
     "id": 87,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9825,
     "lon": 95.52101,
     "mean_dHH_dB": -2.097,
     "mean_dCPR_dB": 4.159,
     "mean_Zstruct_std": 3.61
    },
    {
     "id": 172,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.96052,
     "lon": 95.58423,
     "mean_dHH_dB": -2.755,
     "mean_dCPR_dB": 4.488,
     "mean_Zstruct_std": 3.61
    },
    {
     "id": 356,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91308,
     "lon": 95.58642,
     "mean_dHH_dB": 0.2,
     "mean_dCPR_dB": 3.012,
     "mean_Zstruct_std": 3.61
    },
    {
     "id": 166,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96198,
     "lon": 95.49928,
     "mean_dHH_dB": -0.175,
     "mean_dCPR_dB": 3.189,
     "mean_Zstruct_std": 3.6
    },
    {
     "id": 200,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95553,
     "lon": 95.51041,
     "mean_dHH_dB": -2.297,
     "mean_dCPR_dB": 4.249,
     "mean_Zstruct_std": 3.6
    },
    {
     "id": 278,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93015,
     "lon": 95.59411,
     "mean_dHH_dB": -2.931,
     "mean_dCPR_dB": 4.56,
     "mean_Zstruct_std": 3.6
    },
    {
     "id": 320,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.92085,
     "lon": 95.57812,
     "mean_dHH_dB": -0.483,
     "mean_dCPR_dB": 3.343,
     "mean_Zstruct_std": 3.6
    },
    {
     "id": 355,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.9131,
     "lon": 95.58409,
     "mean_dHH_dB": -2.025,
     "mean_dCPR_dB": 4.11,
     "mean_Zstruct_std": 3.6
    },
    {
     "id": 245,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.94339,
     "lon": 95.5743,
     "mean_dHH_dB": -0.081,
     "mean_dCPR_dB": 3.134,
     "mean_Zstruct_std": 3.59
    },
    {
     "id": 29,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 16.00815,
     "lon": 95.67823,
     "mean_dHH_dB": -0.572,
     "mean_dCPR_dB": 3.369,
     "mean_Zstruct_std": 3.58
    },
    {
     "id": 280,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93034,
     "lon": 95.50169,
     "mean_dHH_dB": -0.532,
     "mean_dCPR_dB": 3.347,
     "mean_Zstruct_std": 3.58
    },
    {
     "id": 289,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92794,
     "lon": 95.47459,
     "mean_dHH_dB": -2.524,
     "mean_dCPR_dB": 4.344,
     "mean_Zstruct_std": 3.58
    },
    {
     "id": 458,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.89069,
     "lon": 95.5698,
     "mean_dHH_dB": -3.014,
     "mean_dCPR_dB": 4.588,
     "mean_Zstruct_std": 3.58
    },
    {
     "id": 96,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97862,
     "lon": 95.58166,
     "mean_dHH_dB": -1.251,
     "mean_dCPR_dB": 3.697,
     "mean_Zstruct_std": 3.57
    },
    {
     "id": 217,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95021,
     "lon": 95.57849,
     "mean_dHH_dB": -1.748,
     "mean_dCPR_dB": 3.946,
     "mean_Zstruct_std": 3.57
    },
    {
     "id": 386,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90799,
     "lon": 95.48088,
     "mean_dHH_dB": -2.121,
     "mean_dCPR_dB": 4.133,
     "mean_Zstruct_std": 3.57
    },
    {
     "id": 442,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.89482,
     "lon": 95.52598,
     "mean_dHH_dB": -0.325,
     "mean_dCPR_dB": 3.234,
     "mean_Zstruct_std": 3.57
    },
    {
     "id": 449,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89324,
     "lon": 95.56031,
     "mean_dHH_dB": -2.338,
     "mean_dCPR_dB": 4.24,
     "mean_Zstruct_std": 3.57
    },
    {
     "id": 123,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97165,
     "lon": 95.59791,
     "mean_dHH_dB": -2.87,
     "mean_dCPR_dB": 4.503,
     "mean_Zstruct_std": 3.56
    },
    {
     "id": 472,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88813,
     "lon": 95.55717,
     "mean_dHH_dB": -2.542,
     "mean_dCPR_dB": 4.334,
     "mean_Zstruct_std": 3.56
    },
    {
     "id": 190,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95723,
     "lon": 95.51883,
     "mean_dHH_dB": -2.772,
     "mean_dCPR_dB": 4.439,
     "mean_Zstruct_std": 3.55
    },
    {
     "id": 244,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.94423,
     "lon": 95.5112,
     "mean_dHH_dB": -2.786,
     "mean_dCPR_dB": 4.444,
     "mean_Zstruct_std": 3.55
    },
    {
     "id": 260,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94005,
     "lon": 95.52048,
     "mean_dHH_dB": -0.252,
     "mean_dCPR_dB": 3.181,
     "mean_Zstruct_std": 3.55
    },
    {
     "id": 531,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87407,
     "lon": 95.52433,
     "mean_dHH_dB": 0.131,
     "mean_dCPR_dB": 2.987,
     "mean_Zstruct_std": 3.55
    },
    {
     "id": 93,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97947,
     "lon": 95.62369,
     "mean_dHH_dB": -2.634,
     "mean_dCPR_dB": 4.364,
     "mean_Zstruct_std": 3.54
    },
    {
     "id": 482,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88632,
     "lon": 95.51169,
     "mean_dHH_dB": -0.842,
     "mean_dCPR_dB": 3.47,
     "mean_Zstruct_std": 3.54
    },
    {
     "id": 538,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87052,
     "lon": 95.51868,
     "mean_dHH_dB": -1.023,
     "mean_dCPR_dB": 3.555,
     "mean_Zstruct_std": 3.54
    },
    {
     "id": 11,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 16.01876,
     "lon": 95.68901,
     "mean_dHH_dB": 1.742,
     "mean_dCPR_dB": 2.162,
     "mean_Zstruct_std": 3.53
    },
    {
     "id": 81,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98375,
     "lon": 95.64242,
     "mean_dHH_dB": -2.058,
     "mean_dCPR_dB": 4.065,
     "mean_Zstruct_std": 3.53
    },
    {
     "id": 115,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.975,
     "lon": 95.54426,
     "mean_dHH_dB": -0.798,
     "mean_dCPR_dB": 3.435,
     "mean_Zstruct_std": 3.53
    },
    {
     "id": 142,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96756,
     "lon": 95.48534,
     "mean_dHH_dB": -1.767,
     "mean_dCPR_dB": 3.924,
     "mean_Zstruct_std": 3.53
    },
    {
     "id": 146,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96577,
     "lon": 95.56095,
     "mean_dHH_dB": -0.575,
     "mean_dCPR_dB": 3.317,
     "mean_Zstruct_std": 3.52
    },
    {
     "id": 307,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92359,
     "lon": 95.53801,
     "mean_dHH_dB": -3.712,
     "mean_dCPR_dB": 4.886,
     "mean_Zstruct_std": 3.52
    },
    {
     "id": 376,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90861,
     "lon": 95.58263,
     "mean_dHH_dB": -3.32,
     "mean_dCPR_dB": 4.687,
     "mean_Zstruct_std": 3.52
    },
    {
     "id": 411,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90275,
     "lon": 95.54335,
     "mean_dHH_dB": -0.886,
     "mean_dCPR_dB": 3.475,
     "mean_Zstruct_std": 3.52
    },
    {
     "id": 412,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.90183,
     "lon": 95.54493,
     "mean_dHH_dB": -1.015,
     "mean_dCPR_dB": 3.536,
     "mean_Zstruct_std": 3.52
    },
    {
     "id": 220,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9494,
     "lon": 95.57008,
     "mean_dHH_dB": -0.963,
     "mean_dCPR_dB": 3.5,
     "mean_Zstruct_std": 3.51
    },
    {
     "id": 265,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.93733,
     "lon": 95.59747,
     "mean_dHH_dB": -1.841,
     "mean_dCPR_dB": 3.943,
     "mean_Zstruct_std": 3.51
    },
    {
     "id": 309,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92285,
     "lon": 95.59961,
     "mean_dHH_dB": -3.596,
     "mean_dCPR_dB": 4.818,
     "mean_Zstruct_std": 3.51
    },
    {
     "id": 90,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98038,
     "lon": 95.62277,
     "mean_dHH_dB": -1.211,
     "mean_dCPR_dB": 3.619,
     "mean_Zstruct_std": 3.5
    },
    {
     "id": 357,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.91252,
     "lon": 95.59481,
     "mean_dHH_dB": -1.085,
     "mean_dCPR_dB": 3.55,
     "mean_Zstruct_std": 3.5
    },
    {
     "id": 447,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89382,
     "lon": 95.53484,
     "mean_dHH_dB": -0.585,
     "mean_dCPR_dB": 3.299,
     "mean_Zstruct_std": 3.5
    },
    {
     "id": 177,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96006,
     "lon": 95.50859,
     "mean_dHH_dB": 0.652,
     "mean_dCPR_dB": 2.674,
     "mean_Zstruct_std": 3.49
    },
    {
     "id": 306,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92387,
     "lon": 95.51375,
     "mean_dHH_dB": 0.634,
     "mean_dCPR_dB": 2.686,
     "mean_Zstruct_std": 3.49
    },
    {
     "id": 462,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89078,
     "lon": 95.5628,
     "mean_dHH_dB": -2.041,
     "mean_dCPR_dB": 4.024,
     "mean_Zstruct_std": 3.49
    },
    {
     "id": 481,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88715,
     "lon": 95.48622,
     "mean_dHH_dB": -0.289,
     "mean_dCPR_dB": 3.144,
     "mean_Zstruct_std": 3.49
    },
    {
     "id": 189,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.95685,
     "lon": 95.51322,
     "mean_dHH_dB": -1.03,
     "mean_dCPR_dB": 3.506,
     "mean_Zstruct_std": 3.48
    },
    {
     "id": 312,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92222,
     "lon": 95.5772,
     "mean_dHH_dB": -1.358,
     "mean_dCPR_dB": 3.675,
     "mean_Zstruct_std": 3.48
    },
    {
     "id": 315,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92191,
     "lon": 95.60334,
     "mean_dHH_dB": -1.704,
     "mean_dCPR_dB": 3.842,
     "mean_Zstruct_std": 3.48
    },
    {
     "id": 394,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90527,
     "lon": 95.55925,
     "mean_dHH_dB": 0.741,
     "mean_dCPR_dB": 2.619,
     "mean_Zstruct_std": 3.48
    },
    {
     "id": 163,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96263,
     "lon": 95.52076,
     "mean_dHH_dB": 0.323,
     "mean_dCPR_dB": 2.822,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 346,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.91547,
     "lon": 95.5142,
     "mean_dHH_dB": -1.889,
     "mean_dCPR_dB": 3.931,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 359,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91302,
     "lon": 95.51454,
     "mean_dHH_dB": -0.817,
     "mean_dCPR_dB": 3.389,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 502,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.88033,
     "lon": 95.52954,
     "mean_dHH_dB": -0.837,
     "mean_dCPR_dB": 3.402,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 520,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87621,
     "lon": 95.49542,
     "mean_dHH_dB": 0.052,
     "mean_dCPR_dB": 2.961,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 542,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.86876,
     "lon": 95.47573,
     "mean_dHH_dB": -1.299,
     "mean_dCPR_dB": 3.632,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 549,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.86712,
     "lon": 95.57743,
     "mean_dHH_dB": -1.327,
     "mean_dCPR_dB": 3.646,
     "mean_Zstruct_std": 3.47
    },
    {
     "id": 229,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9475,
     "lon": 95.57846,
     "mean_dHH_dB": -0.229,
     "mean_dCPR_dB": 3.088,
     "mean_Zstruct_std": 3.46
    },
    {
     "id": 340,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91744,
     "lon": 95.59954,
     "mean_dHH_dB": -2.35,
     "mean_dCPR_dB": 4.147,
     "mean_Zstruct_std": 3.46
    },
    {
     "id": 396,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90489,
     "lon": 95.59098,
     "mean_dHH_dB": -1.482,
     "mean_dCPR_dB": 3.713,
     "mean_Zstruct_std": 3.46
    },
    {
     "id": 175,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96053,
     "lon": 95.54595,
     "mean_dHH_dB": -0.847,
     "mean_dCPR_dB": 3.391,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 182,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95847,
     "lon": 95.5674,
     "mean_dHH_dB": -1.224,
     "mean_dCPR_dB": 3.577,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 334,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.91912,
     "lon": 95.53376,
     "mean_dHH_dB": -1.409,
     "mean_dCPR_dB": 3.667,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 441,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89431,
     "lon": 95.52392,
     "mean_dHH_dB": -0.554,
     "mean_dCPR_dB": 3.247,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 499,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88252,
     "lon": 95.49643,
     "mean_dHH_dB": 0.541,
     "mean_dCPR_dB": 2.698,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 525,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87499,
     "lon": 95.52247,
     "mean_dHH_dB": 0.421,
     "mean_dCPR_dB": 2.76,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 536,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.87141,
     "lon": 95.52009,
     "mean_dHH_dB": -0.522,
     "mean_dCPR_dB": 3.224,
     "mean_Zstruct_std": 3.45
    },
    {
     "id": 144,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96664,
     "lon": 95.56377,
     "mean_dHH_dB": -2.794,
     "mean_dCPR_dB": 4.359,
     "mean_Zstruct_std": 3.44
    },
    {
     "id": 366,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.9106,
     "lon": 95.58984,
     "mean_dHH_dB": -0.059,
     "mean_dCPR_dB": 2.99,
     "mean_Zstruct_std": 3.44
    },
    {
     "id": 438,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.89523,
     "lon": 95.56846,
     "mean_dHH_dB": -1.757,
     "mean_dCPR_dB": 3.835,
     "mean_Zstruct_std": 3.44
    },
    {
     "id": 513,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.87694,
     "lon": 95.47116,
     "mean_dHH_dB": -2.469,
     "mean_dCPR_dB": 4.182,
     "mean_Zstruct_std": 3.43
    },
    {
     "id": 171,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.961,
     "lon": 95.58237,
     "mean_dHH_dB": -1.527,
     "mean_dCPR_dB": 3.704,
     "mean_Zstruct_std": 3.42
    },
    {
     "id": 371,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91025,
     "lon": 95.52011,
     "mean_dHH_dB": -1.991,
     "mean_dCPR_dB": 3.933,
     "mean_Zstruct_std": 3.42
    },
    {
     "id": 432,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.89827,
     "lon": 95.52435,
     "mean_dHH_dB": -1.503,
     "mean_dCPR_dB": 3.69,
     "mean_Zstruct_std": 3.42
    },
    {
     "id": 145,
     "area_m2": 50000.0,
     "pixels_100m": 5,
     "lat": 15.96507,
     "lon": 95.48233,
     "mean_dHH_dB": -0.323,
     "mean_dCPR_dB": 3.093,
     "mean_Zstruct_std": 3.41
    },
    {
     "id": 162,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96307,
     "lon": 95.48342,
     "mean_dHH_dB": -0.147,
     "mean_dCPR_dB": 3.006,
     "mean_Zstruct_std": 3.41
    },
    {
     "id": 365,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.91078,
     "lon": 95.582,
     "mean_dHH_dB": -1.668,
     "mean_dCPR_dB": 3.766,
     "mean_Zstruct_std": 3.41
    },
    {
     "id": 374,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90987,
     "lon": 95.47437,
     "mean_dHH_dB": -2.759,
     "mean_dCPR_dB": 4.312,
     "mean_Zstruct_std": 3.41
    },
    {
     "id": 492,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88457,
     "lon": 95.47499,
     "mean_dHH_dB": -1.809,
     "mean_dCPR_dB": 3.839,
     "mean_Zstruct_std": 3.41
    },
    {
     "id": 349,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.91504,
     "lon": 95.57291,
     "mean_dHH_dB": -0.816,
     "mean_dCPR_dB": 3.333,
     "mean_Zstruct_std": 3.4
    },
    {
     "id": 417,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9017,
     "lon": 95.55547,
     "mean_dHH_dB": -0.583,
     "mean_dCPR_dB": 3.215,
     "mean_Zstruct_std": 3.4
    },
    {
     "id": 483,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88654,
     "lon": 95.53941,
     "mean_dHH_dB": 0.471,
     "mean_dCPR_dB": 2.691,
     "mean_Zstruct_std": 3.4
    },
    {
     "id": 505,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87964,
     "lon": 95.51133,
     "mean_dHH_dB": -1.215,
     "mean_dCPR_dB": 3.531,
     "mean_Zstruct_std": 3.4
    },
    {
     "id": 522,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87549,
     "lon": 95.55701,
     "mean_dHH_dB": -0.937,
     "mean_dCPR_dB": 3.388,
     "mean_Zstruct_std": 3.4
    },
    {
     "id": 114,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.97439,
     "lon": 95.63296,
     "mean_dHH_dB": -1.971,
     "mean_dCPR_dB": 3.891,
     "mean_Zstruct_std": 3.38
    },
    {
     "id": 235,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9459,
     "lon": 95.5607,
     "mean_dHH_dB": -1.066,
     "mean_dCPR_dB": 3.434,
     "mean_Zstruct_std": 3.38
    },
    {
     "id": 241,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94498,
     "lon": 95.56256,
     "mean_dHH_dB": 0.625,
     "mean_dCPR_dB": 2.594,
     "mean_Zstruct_std": 3.38
    },
    {
     "id": 530,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87412,
     "lon": 95.51966,
     "mean_dHH_dB": -1.706,
     "mean_dCPR_dB": 3.758,
     "mean_Zstruct_std": 3.38
    },
    {
     "id": 41,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00212,
     "lon": 95.61745,
     "mean_dHH_dB": -1.717,
     "mean_dCPR_dB": 3.759,
     "mean_Zstruct_std": 3.37
    },
    {
     "id": 523,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87542,
     "lon": 95.56261,
     "mean_dHH_dB": 0.423,
     "mean_dCPR_dB": 2.684,
     "mean_Zstruct_std": 3.37
    },
    {
     "id": 529,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87425,
     "lon": 95.50846,
     "mean_dHH_dB": -0.996,
     "mean_dCPR_dB": 3.395,
     "mean_Zstruct_std": 3.37
    },
    {
     "id": 31,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00528,
     "lon": 95.65484,
     "mean_dHH_dB": 0.112,
     "mean_dCPR_dB": 2.829,
     "mean_Zstruct_std": 3.36
    },
    {
     "id": 42,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 16.00111,
     "lon": 95.66319,
     "mean_dHH_dB": -2.353,
     "mean_dCPR_dB": 4.064,
     "mean_Zstruct_std": 3.36
    },
    {
     "id": 86,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98274,
     "lon": 95.57704,
     "mean_dHH_dB": 0.092,
     "mean_dCPR_dB": 2.836,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 187,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95651,
     "lon": 95.6542,
     "mean_dHH_dB": 0.183,
     "mean_dCPR_dB": 2.784,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 279,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93063,
     "lon": 95.47649,
     "mean_dHH_dB": -1.731,
     "mean_dCPR_dB": 3.746,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 290,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92785,
     "lon": 95.48205,
     "mean_dHH_dB": -1.989,
     "mean_dCPR_dB": 3.876,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 361,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91257,
     "lon": 95.55281,
     "mean_dHH_dB": 0.277,
     "mean_dCPR_dB": 2.739,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 370,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91044,
     "lon": 95.50331,
     "mean_dHH_dB": -0.751,
     "mean_dCPR_dB": 3.256,
     "mean_Zstruct_std": 3.35
    },
    {
     "id": 250,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94183,
     "lon": 95.59893,
     "mean_dHH_dB": 0.33,
     "mean_dCPR_dB": 2.702,
     "mean_Zstruct_std": 3.34
    },
    {
     "id": 404,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90407,
     "lon": 95.5079,
     "mean_dHH_dB": -2.834,
     "mean_dCPR_dB": 4.29,
     "mean_Zstruct_std": 3.34
    },
    {
     "id": 105,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97683,
     "lon": 95.54242,
     "mean_dHH_dB": -0.138,
     "mean_dCPR_dB": 2.93,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 122,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97226,
     "lon": 95.54703,
     "mean_dHH_dB": 0.371,
     "mean_dCPR_dB": 2.675,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 239,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94592,
     "lon": 95.48228,
     "mean_dHH_dB": -3.772,
     "mean_dCPR_dB": 4.743,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 249,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94223,
     "lon": 95.56532,
     "mean_dHH_dB": -0.372,
     "mean_dCPR_dB": 3.048,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 288,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92766,
     "lon": 95.57541,
     "mean_dHH_dB": -0.183,
     "mean_dCPR_dB": 2.948,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 345,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91584,
     "lon": 95.58179,
     "mean_dHH_dB": -0.099,
     "mean_dCPR_dB": 2.909,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 392,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.90599,
     "lon": 95.49812,
     "mean_dHH_dB": -1.756,
     "mean_dCPR_dB": 3.736,
     "mean_Zstruct_std": 3.33
    },
    {
     "id": 89,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98091,
     "lon": 95.57889,
     "mean_dHH_dB": -0.938,
     "mean_dCPR_dB": 3.326,
     "mean_Zstruct_std": 3.32
    },
    {
     "id": 330,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92001,
     "lon": 95.53517,
     "mean_dHH_dB": -0.595,
     "mean_dCPR_dB": 3.15,
     "mean_Zstruct_std": 3.32
    },
    {
     "id": 351,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.91393,
     "lon": 95.59017,
     "mean_dHH_dB": 0.75,
     "mean_dCPR_dB": 2.479,
     "mean_Zstruct_std": 3.32
    },
    {
     "id": 476,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88805,
     "lon": 95.48717,
     "mean_dHH_dB": -2.336,
     "mean_dCPR_dB": 4.018,
     "mean_Zstruct_std": 3.32
    },
    {
     "id": 47,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.99783,
     "lon": 95.59871,
     "mean_dHH_dB": -0.45,
     "mean_dCPR_dB": 3.066,
     "mean_Zstruct_std": 3.31
    },
    {
     "id": 80,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98399,
     "lon": 95.62281,
     "mean_dHH_dB": 0.524,
     "mean_dCPR_dB": 2.568,
     "mean_Zstruct_std": 3.3
    },
    {
     "id": 397,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90476,
     "lon": 95.60218,
     "mean_dHH_dB": -0.395,
     "mean_dCPR_dB": 3.035,
     "mean_Zstruct_std": 3.3
    },
    {
     "id": 498,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88185,
     "lon": 95.47589,
     "mean_dHH_dB": -1.274,
     "mean_dCPR_dB": 3.472,
     "mean_Zstruct_std": 3.3
    },
    {
     "id": 136,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96793,
     "lon": 95.60673,
     "mean_dHH_dB": 0.268,
     "mean_dCPR_dB": 2.695,
     "mean_Zstruct_std": 3.29
    },
    {
     "id": 273,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93142,
     "lon": 95.56332,
     "mean_dHH_dB": -1.301,
     "mean_dCPR_dB": 3.481,
     "mean_Zstruct_std": 3.29
    },
    {
     "id": 331,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.91942,
     "lon": 95.54636,
     "mean_dHH_dB": -1.712,
     "mean_dCPR_dB": 3.681,
     "mean_Zstruct_std": 3.29
    },
    {
     "id": 398,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90474,
     "lon": 95.52751,
     "mean_dHH_dB": -1.013,
     "mean_dCPR_dB": 3.336,
     "mean_Zstruct_std": 3.29
    },
    {
     "id": 406,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90391,
     "lon": 95.52096,
     "mean_dHH_dB": -1.105,
     "mean_dCPR_dB": 3.382,
     "mean_Zstruct_std": 3.29
    },
    {
     "id": 382,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90826,
     "lon": 95.53595,
     "mean_dHH_dB": -3.523,
     "mean_dCPR_dB": 4.581,
     "mean_Zstruct_std": 3.28
    },
    {
     "id": 443,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89478,
     "lon": 95.52925,
     "mean_dHH_dB": -0.705,
     "mean_dCPR_dB": 3.167,
     "mean_Zstruct_std": 3.28
    },
    {
     "id": 224,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94858,
     "lon": 95.48604,
     "mean_dHH_dB": 0.149,
     "mean_dCPR_dB": 2.738,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 228,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94755,
     "lon": 95.57379,
     "mean_dHH_dB": -1.635,
     "mean_dCPR_dB": 3.622,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 254,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.94152,
     "lon": 95.47149,
     "mean_dHH_dB": -1.248,
     "mean_dCPR_dB": 3.428,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 287,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92827,
     "lon": 95.52407,
     "mean_dHH_dB": -1.435,
     "mean_dCPR_dB": 3.527,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 433,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89827,
     "lon": 95.5405,
     "mean_dHH_dB": -0.853,
     "mean_dCPR_dB": 3.232,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 468,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.88856,
     "lon": 95.48157,
     "mean_dHH_dB": 0.014,
     "mean_dCPR_dB": 2.804,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 469,
     "area_m2": 30000.0,
     "pixels_100m": 3,
     "lat": 15.88962,
     "lon": 95.48373,
     "mean_dHH_dB": -0.495,
     "mean_dCPR_dB": 3.058,
     "mean_Zstruct_std": 3.27
    },
    {
     "id": 32,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00516,
     "lon": 95.66418,
     "mean_dHH_dB": -1.368,
     "mean_dCPR_dB": 3.483,
     "mean_Zstruct_std": 3.26
    },
    {
     "id": 352,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91399,
     "lon": 95.5855,
     "mean_dHH_dB": -0.419,
     "mean_dCPR_dB": 3.013,
     "mean_Zstruct_std": 3.26
    },
    {
     "id": 480,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.88629,
     "lon": 95.59821,
     "mean_dHH_dB": 0.393,
     "mean_dCPR_dB": 2.602,
     "mean_Zstruct_std": 3.26
    },
    {
     "id": 121,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97272,
     "lon": 95.58438,
     "mean_dHH_dB": -0.783,
     "mean_dCPR_dB": 3.179,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 165,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.96172,
     "lon": 95.55997,
     "mean_dHH_dB": -1.707,
     "mean_dCPR_dB": 3.647,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 174,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96059,
     "lon": 95.54035,
     "mean_dHH_dB": -2.865,
     "mean_dCPR_dB": 4.223,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 183,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95824,
     "lon": 95.58607,
     "mean_dHH_dB": -3.393,
     "mean_dCPR_dB": 4.489,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 389,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90662,
     "lon": 95.521,
     "mean_dHH_dB": 0.725,
     "mean_dCPR_dB": 2.429,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 497,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88323,
     "lon": 95.51324,
     "mean_dHH_dB": -0.049,
     "mean_dCPR_dB": 2.818,
     "mean_Zstruct_std": 3.25
    },
    {
     "id": 131,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96881,
     "lon": 95.53298,
     "mean_dHH_dB": -0.75,
     "mean_dCPR_dB": 3.16,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 184,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95813,
     "lon": 95.51977,
     "mean_dHH_dB": -3.515,
     "mean_dCPR_dB": 4.536,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 203,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95459,
     "lon": 95.51319,
     "mean_dHH_dB": -3.117,
     "mean_dCPR_dB": 4.343,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 240,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94571,
     "lon": 95.50001,
     "mean_dHH_dB": -0.192,
     "mean_dCPR_dB": 2.879,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 261,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.93952,
     "lon": 95.52701,
     "mean_dHH_dB": 0.692,
     "mean_dCPR_dB": 2.437,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 364,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91152,
     "lon": 95.56587,
     "mean_dHH_dB": -0.205,
     "mean_dCPR_dB": 2.886,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 408,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90318,
     "lon": 95.58349,
     "mean_dHH_dB": -0.261,
     "mean_dCPR_dB": 2.916,
     "mean_Zstruct_std": 3.24
    },
    {
     "id": 9,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.02029,
     "lon": 95.68212,
     "mean_dHH_dB": 1.374,
     "mean_dCPR_dB": 2.087,
     "mean_Zstruct_std": 3.23
    },
    {
     "id": 66,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9897,
     "lon": 95.67238,
     "mean_dHH_dB": -0.343,
     "mean_dCPR_dB": 2.947,
     "mean_Zstruct_std": 3.23
    },
    {
     "id": 158,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96306,
     "lon": 95.56092,
     "mean_dHH_dB": -4.173,
     "mean_dCPR_dB": 4.858,
     "mean_Zstruct_std": 3.23
    },
    {
     "id": 503,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87983,
     "lon": 95.49453,
     "mean_dHH_dB": -2.234,
     "mean_dCPR_dB": 3.885,
     "mean_Zstruct_std": 3.22
    },
    {
     "id": 73,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98827,
     "lon": 95.64248,
     "mean_dHH_dB": -1.118,
     "mean_dCPR_dB": 3.311,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 176,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96026,
     "lon": 95.56835,
     "mean_dHH_dB": -1.833,
     "mean_dCPR_dB": 3.671,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 304,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92371,
     "lon": 95.60336,
     "mean_dHH_dB": -3.753,
     "mean_dCPR_dB": 4.633,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 311,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.92233,
     "lon": 95.56834,
     "mean_dHH_dB": -1.284,
     "mean_dCPR_dB": 3.396,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 434,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.89738,
     "lon": 95.53908,
     "mean_dHH_dB": -1.414,
     "mean_dCPR_dB": 3.458,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 539,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87049,
     "lon": 95.52148,
     "mean_dHH_dB": -1.345,
     "mean_dCPR_dB": 3.428,
     "mean_Zstruct_std": 3.21
    },
    {
     "id": 7,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.0211,
     "lon": 95.6896,
     "mean_dHH_dB": 1.456,
     "mean_dCPR_dB": 2.018,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 160,
     "area_m2": 40000.0,
     "pixels_100m": 4,
     "lat": 15.9617,
     "lon": 95.5989,
     "mean_dHH_dB": -1.245,
     "mean_dCPR_dB": 3.366,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 216,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.94979,
     "lon": 95.57569,
     "mean_dHH_dB": -0.538,
     "mean_dCPR_dB": 3.016,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 305,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.9236,
     "lon": 95.49787,
     "mean_dHH_dB": -0.108,
     "mean_dCPR_dB": 2.801,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 325,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92093,
     "lon": 95.53331,
     "mean_dHH_dB": -1.356,
     "mean_dCPR_dB": 3.425,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 500,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88163,
     "lon": 95.57202,
     "mean_dHH_dB": -0.248,
     "mean_dCPR_dB": 2.869,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 528,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.87465,
     "lon": 95.47347,
     "mean_dHH_dB": -2.245,
     "mean_dCPR_dB": 3.868,
     "mean_Zstruct_std": 3.2
    },
    {
     "id": 113,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97495,
     "lon": 95.62363,
     "mean_dHH_dB": -2.878,
     "mean_dCPR_dB": 4.178,
     "mean_Zstruct_std": 3.19
    },
    {
     "id": 185,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95758,
     "lon": 95.56645,
     "mean_dHH_dB": -2.354,
     "mean_dCPR_dB": 3.914,
     "mean_Zstruct_std": 3.19
    },
    {
     "id": 196,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95635,
     "lon": 95.51695,
     "mean_dHH_dB": -0.38,
     "mean_dCPR_dB": 2.924,
     "mean_Zstruct_std": 3.19
    },
    {
     "id": 256,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94049,
     "lon": 95.5597,
     "mean_dHH_dB": -0.702,
     "mean_dCPR_dB": 3.089,
     "mean_Zstruct_std": 3.19
    },
    {
     "id": 418,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90155,
     "lon": 95.56854,
     "mean_dHH_dB": -3.62,
     "mean_dCPR_dB": 4.547,
     "mean_Zstruct_std": 3.19
    },
    {
     "id": 237,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94569,
     "lon": 95.57844,
     "mean_dHH_dB": 1.523,
     "mean_dCPR_dB": 1.964,
     "mean_Zstruct_std": 3.18
    },
    {
     "id": 295,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92585,
     "lon": 95.57538,
     "mean_dHH_dB": 0.039,
     "mean_dCPR_dB": 2.708,
     "mean_Zstruct_std": 3.18
    },
    {
     "id": 300,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92484,
     "lon": 95.5847,
     "mean_dHH_dB": -3.114,
     "mean_dCPR_dB": 4.287,
     "mean_Zstruct_std": 3.18
    },
    {
     "id": 534,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87158,
     "lon": 95.58216,
     "mean_dHH_dB": 0.067,
     "mean_dCPR_dB": 2.693,
     "mean_Zstruct_std": 3.18
    },
    {
     "id": 259,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94054,
     "lon": 95.47848,
     "mean_dHH_dB": -0.209,
     "mean_dCPR_dB": 2.816,
     "mean_Zstruct_std": 3.16
    },
    {
     "id": 501,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88142,
     "lon": 95.58975,
     "mean_dHH_dB": 0.228,
     "mean_dCPR_dB": 2.595,
     "mean_Zstruct_std": 3.16
    },
    {
     "id": 104,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97733,
     "lon": 95.49947,
     "mean_dHH_dB": -2.183,
     "mean_dCPR_dB": 3.792,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 317,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92185,
     "lon": 95.53239,
     "mean_dHH_dB": -2.119,
     "mean_dCPR_dB": 3.765,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 336,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91826,
     "lon": 95.53048,
     "mean_dHH_dB": -0.459,
     "mean_dCPR_dB": 2.932,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 358,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91314,
     "lon": 95.50428,
     "mean_dHH_dB": -1.421,
     "mean_dCPR_dB": 3.414,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 401,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90418,
     "lon": 95.57511,
     "mean_dHH_dB": 0.317,
     "mean_dCPR_dB": 2.542,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 475,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.8879,
     "lon": 95.57677,
     "mean_dHH_dB": -2.244,
     "mean_dCPR_dB": 3.827,
     "mean_Zstruct_std": 3.15
    },
    {
     "id": 33,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.00447,
     "lon": 95.64736,
     "mean_dHH_dB": -2.079,
     "mean_dCPR_dB": 3.731,
     "mean_Zstruct_std": 3.14
    },
    {
     "id": 110,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97592,
     "lon": 95.54334,
     "mean_dHH_dB": 0.484,
     "mean_dCPR_dB": 2.455,
     "mean_Zstruct_std": 3.14
    },
    {
     "id": 519,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.87629,
     "lon": 95.48842,
     "mean_dHH_dB": -1.051,
     "mean_dCPR_dB": 3.218,
     "mean_Zstruct_std": 3.14
    },
    {
     "id": 310,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92273,
     "lon": 95.53427,
     "mean_dHH_dB": -1.663,
     "mean_dCPR_dB": 3.513,
     "mean_Zstruct_std": 3.13
    },
    {
     "id": 322,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.92159,
     "lon": 95.47684,
     "mean_dHH_dB": -0.383,
     "mean_dCPR_dB": 2.88,
     "mean_Zstruct_std": 3.13
    },
    {
     "id": 430,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89897,
     "lon": 95.47983,
     "mean_dHH_dB": -1.605,
     "mean_dCPR_dB": 3.485,
     "mean_Zstruct_std": 3.13
    },
    {
     "id": 537,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87089,
     "lon": 95.56442,
     "mean_dHH_dB": -0.472,
     "mean_dCPR_dB": 2.923,
     "mean_Zstruct_std": 3.13
    },
    {
     "id": 143,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96671,
     "lon": 95.55816,
     "mean_dHH_dB": -1.273,
     "mean_dCPR_dB": 3.309,
     "mean_Zstruct_std": 3.12
    },
    {
     "id": 282,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9292,
     "lon": 95.59783,
     "mean_dHH_dB": -1.753,
     "mean_dCPR_dB": 3.549,
     "mean_Zstruct_std": 3.12
    },
    {
     "id": 94,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97943,
     "lon": 95.62649,
     "mean_dHH_dB": -0.722,
     "mean_dCPR_dB": 3.031,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 140,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96707,
     "lon": 95.60299,
     "mean_dHH_dB": 2.158,
     "mean_dCPR_dB": 1.59,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 231,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94731,
     "lon": 95.59433,
     "mean_dHH_dB": -0.776,
     "mean_dCPR_dB": 3.052,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 266,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93782,
     "lon": 95.47938,
     "mean_dHH_dB": -0.315,
     "mean_dCPR_dB": 2.821,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 369,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91049,
     "lon": 95.57612,
     "mean_dHH_dB": -1.689,
     "mean_dCPR_dB": 3.512,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 403,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90434,
     "lon": 95.48457,
     "mean_dHH_dB": -0.305,
     "mean_dCPR_dB": 2.816,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 466,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.8899,
     "lon": 95.56092,
     "mean_dHH_dB": -2.066,
     "mean_dCPR_dB": 3.697,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 526,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87433,
     "lon": 95.57846,
     "mean_dHH_dB": -0.395,
     "mean_dCPR_dB": 2.862,
     "mean_Zstruct_std": 3.11
    },
    {
     "id": 27,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01002,
     "lon": 95.63623,
     "mean_dHH_dB": -1.076,
     "mean_dCPR_dB": 3.198,
     "mean_Zstruct_std": 3.1
    },
    {
     "id": 150,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96501,
     "lon": 95.54881,
     "mean_dHH_dB": -3.264,
     "mean_dCPR_dB": 4.287,
     "mean_Zstruct_std": 3.1
    },
    {
     "id": 180,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95918,
     "lon": 95.58328,
     "mean_dHH_dB": -0.594,
     "mean_dCPR_dB": 2.958,
     "mean_Zstruct_std": 3.1
    },
    {
     "id": 193,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95646,
     "lon": 95.58418,
     "mean_dHH_dB": -2.389,
     "mean_dCPR_dB": 3.855,
     "mean_Zstruct_std": 3.1
    },
    {
     "id": 294,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.92615,
     "lon": 95.55065,
     "mean_dHH_dB": 0.239,
     "mean_dCPR_dB": 2.542,
     "mean_Zstruct_std": 3.1
    },
    {
     "id": 112,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97523,
     "lon": 95.60029,
     "mean_dHH_dB": -1.397,
     "mean_dCPR_dB": 3.344,
     "mean_Zstruct_std": 3.09
    },
    {
     "id": 348,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91548,
     "lon": 95.53604,
     "mean_dHH_dB": -2.171,
     "mean_dCPR_dB": 3.733,
     "mean_Zstruct_std": 3.09
    },
    {
     "id": 487,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.88522,
     "lon": 95.5744,
     "mean_dHH_dB": -1.95,
     "mean_dCPR_dB": 3.624,
     "mean_Zstruct_std": 3.09
    },
    {
     "id": 495,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88367,
     "lon": 95.55245,
     "mean_dHH_dB": -1.465,
     "mean_dCPR_dB": 3.384,
     "mean_Zstruct_std": 3.09
    },
    {
     "id": 10,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.02026,
     "lon": 95.68492,
     "mean_dHH_dB": 0.648,
     "mean_dCPR_dB": 2.319,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 116,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97422,
     "lon": 95.60961,
     "mean_dHH_dB": -0.85,
     "mean_dCPR_dB": 3.063,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 118,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9738,
     "lon": 95.49289,
     "mean_dHH_dB": -1.656,
     "mean_dCPR_dB": 3.466,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 147,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.96563,
     "lon": 95.57262,
     "mean_dHH_dB": -1.83,
     "mean_dCPR_dB": 3.554,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 243,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94496,
     "lon": 95.48693,
     "mean_dHH_dB": -0.246,
     "mean_dCPR_dB": 2.767,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 344,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91588,
     "lon": 95.57899,
     "mean_dHH_dB": -1.862,
     "mean_dCPR_dB": 3.575,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 409,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90349,
     "lon": 95.47989,
     "mean_dHH_dB": 0.852,
     "mean_dCPR_dB": 2.211,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 410,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90278,
     "lon": 95.54055,
     "mean_dHH_dB": -2.653,
     "mean_dCPR_dB": 3.97,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 504,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87981,
     "lon": 95.4964,
     "mean_dHH_dB": -1.538,
     "mean_dCPR_dB": 3.409,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 545,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.86811,
     "lon": 95.56998,
     "mean_dHH_dB": 0.614,
     "mean_dCPR_dB": 2.33,
     "mean_Zstruct_std": 3.08
    },
    {
     "id": 13,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.01859,
     "lon": 95.6737,
     "mean_dHH_dB": -0.789,
     "mean_dCPR_dB": 3.023,
     "mean_Zstruct_std": 3.07
    },
    {
     "id": 521,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.87587,
     "lon": 95.52435,
     "mean_dHH_dB": -3.143,
     "mean_dCPR_dB": 4.2,
     "mean_Zstruct_std": 3.07
    },
    {
     "id": 126,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97056,
     "lon": 95.53767,
     "mean_dHH_dB": -1.605,
     "mean_dCPR_dB": 3.421,
     "mean_Zstruct_std": 3.06
    },
    {
     "id": 210,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95268,
     "lon": 95.59813,
     "mean_dHH_dB": -1.138,
     "mean_dCPR_dB": 3.193,
     "mean_Zstruct_std": 3.06
    },
    {
     "id": 232,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94766,
     "lon": 95.4879,
     "mean_dHH_dB": -0.154,
     "mean_dCPR_dB": 2.697,
     "mean_Zstruct_std": 3.06
    },
    {
     "id": 264,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93825,
     "lon": 95.52046,
     "mean_dHH_dB": 0.971,
     "mean_dCPR_dB": 2.135,
     "mean_Zstruct_std": 3.06
    },
    {
     "id": 67,
     "area_m2": 20000.0,
     "pixels_100m": 2,
     "lat": 15.98998,
     "lon": 95.57574,
     "mean_dHH_dB": -0.456,
     "mean_dCPR_dB": 2.843,
     "mean_Zstruct_std": 3.05
    },
    {
     "id": 82,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98347,
     "lon": 95.59106,
     "mean_dHH_dB": -0.247,
     "mean_dCPR_dB": 2.731,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 85,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.98302,
     "lon": 95.5537,
     "mean_dHH_dB": 0.234,
     "mean_dCPR_dB": 2.491,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 106,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97681,
     "lon": 95.54429,
     "mean_dHH_dB": 0.711,
     "mean_dCPR_dB": 2.249,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 321,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92113,
     "lon": 95.59306,
     "mean_dHH_dB": -3.093,
     "mean_dCPR_dB": 4.156,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 324,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92116,
     "lon": 95.51371,
     "mean_dHH_dB": -1.504,
     "mean_dCPR_dB": 3.359,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 454,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.89246,
     "lon": 95.57309,
     "mean_dHH_dB": -2.66,
     "mean_dCPR_dB": 3.932,
     "mean_Zstruct_std": 3.04
    },
    {
     "id": 12,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 16.02018,
     "lon": 95.69146,
     "mean_dHH_dB": 1.764,
     "mean_dCPR_dB": 1.712,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 125,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97106,
     "lon": 95.57223,
     "mean_dHH_dB": -1.715,
     "mean_dCPR_dB": 3.454,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 139,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96735,
     "lon": 95.57965,
     "mean_dHH_dB": 1.727,
     "mean_dCPR_dB": 1.736,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 319,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92141,
     "lon": 95.56972,
     "mean_dHH_dB": 0.032,
     "mean_dCPR_dB": 2.579,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 323,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92118,
     "lon": 95.51184,
     "mean_dHH_dB": -2.589,
     "mean_dCPR_dB": 3.888,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 341,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.91753,
     "lon": 95.51553,
     "mean_dHH_dB": -1.651,
     "mean_dCPR_dB": 3.425,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 400,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.90441,
     "lon": 95.55551,
     "mean_dHH_dB": -2.11,
     "mean_dCPR_dB": 3.648,
     "mean_Zstruct_std": 3.03
    },
    {
     "id": 204,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.95357,
     "lon": 95.59908,
     "mean_dHH_dB": -1.379,
     "mean_dCPR_dB": 3.282,
     "mean_Zstruct_std": 3.02
    },
    {
     "id": 253,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.94211,
     "lon": 95.49903,
     "mean_dHH_dB": -0.725,
     "mean_dCPR_dB": 2.947,
     "mean_Zstruct_std": 3.02
    },
    {
     "id": 263,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93859,
     "lon": 95.49059,
     "mean_dHH_dB": 0.69,
     "mean_dCPR_dB": 2.244,
     "mean_Zstruct_std": 3.02
    },
    {
     "id": 303,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.9238,
     "lon": 95.59589,
     "mean_dHH_dB": -2.173,
     "mean_dCPR_dB": 3.672,
     "mean_Zstruct_std": 3.02
    },
    {
     "id": 138,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.96779,
     "lon": 95.54324,
     "mean_dHH_dB": -1.205,
     "mean_dCPR_dB": 3.178,
     "mean_Zstruct_std": 3.01
    },
    {
     "id": 470,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.88918,
     "lon": 95.54505,
     "mean_dHH_dB": -0.73,
     "mean_dCPR_dB": 2.947,
     "mean_Zstruct_std": 3.01
    },
    {
     "id": 488,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.8854,
     "lon": 95.48153,
     "mean_dHH_dB": 0.194,
     "mean_dCPR_dB": 2.479,
     "mean_Zstruct_std": 3.01
    },
    {
     "id": 91,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.97999,
     "lon": 95.58074,
     "mean_dHH_dB": -0.819,
     "mean_dCPR_dB": 2.98,
     "mean_Zstruct_std": 3.0
    },
    {
     "id": 270,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.93377,
     "lon": 95.51667,
     "mean_dHH_dB": -0.583,
     "mean_dCPR_dB": 2.864,
     "mean_Zstruct_std": 3.0
    },
    {
     "id": 299,
     "area_m2": 10000.0,
     "pixels_100m": 1,
     "lat": 15.92523,
     "lon": 95.55204,
     "mean_dHH_dB": -0.862,
     "mean_dCPR_dB": 3.003,
     "mean_Zstruct_std": 3.0
    }
   ],
   "flaggedCount": 454,
   "flaggedAreaTotalM2": 7660000.0,
   "regime": {
    "median_dCPR_dB": -0.085,
    "median_dHH_dB": 0.025,
    "broadPatchCount": 51,
    "broadPatchAreaTotal_m2": 9360000.0,
    "lowSnrFlagCount": 45,
    "lowSnrFlagArea_m2": 610000.0,
    "snrFloorDb": -12.0,
    "discreteMax_m2": 50000.0,
    "interpretation": "broad regional CPR patches (51 patches, 9,360,000 m2 total = ~0.18 km2 avg per patch) = surface-state shift between epochs (post-monsoon drying regime); discrete small-area candidates are the tip-and-cue targets pending persistence re-lock (dual-period rule needs a 3rd epoch)"
   },
   "caseClass": "RIVERINE_CONFOUNDER_LIBRARY",
   "geoVerdict": {
    "in_country": "MYANMAR",
    "nearest_indian_mainland_border_km": 727.4,
    "border_relevance": "NONE \u2014 AOI is ~800 km from the India-Myanmar border and outside India entirely; the 454 flagged clusters are river-corridor change processes (channel migration, sandbar / vegetation dynamics) and are retained deliberately as a confounder library for gate calibration."
   },
   "evidenceMap": "assets/cases/seg009_033035_maps.png",
   "evidencePanels": {
    "before": "assets/cases/seg009_033035_before.png",
    "after": "assets/cases/seg009_033035_after.png",
    "delta": "assets/cases/seg009_033035_delta.png"
   },
   "rulesVerdicts": [
    {
     "rule": "R1 joint observation",
     "ok": true
    },
    {
     "rule": "R2 same CRID",
     "ok": true
    },
    {
     "rule": "R3 same geometry",
     "ok": true,
     "detail": "same frame/segment/pass/polMode verified from granule IDs"
    },
    {
     "rule": "R4 in-window separation",
     "ok": true
    }
   ]
  }
 ],
 "taskingQueue": {
  "status": "QUEUED \u2014 awaiting operator Earthdata JWT reissue to fetch+process",
  "zones": {
   "INDIA_MYANMAR_EAST": {
    "desc": "Mizoram/Manipur/Nagaland border sector",
    "bbox": "92.6,21.9,94.9,25.5",
    "collections": {
     "GCOV": {
      "hits": 75,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_141_A_014_4005_DHDH_A_20261220T231315_20261220T231349_P05036_N_F_J_001",
        "time": "2026-12-20T23:13:15.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_141_A_013_4005_DHDH_A_20261220T231241_20261220T231316_P05036_N_F_J_001",
        "time": "2026-12-20T23:12:41.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_141_A_012_4005_DHDH_A_20261220T231208_20261220T231242_P05036_N_F_J_001",
        "time": "2026-12-20T23:12:08.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_091_D_076_4005_DHDH_A_20261217T123423_20261217T123458_P05036_N_F_J_001",
        "time": "2026-12-17T12:34:23.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_091_D_075_4005_DHDH_A_20261217T123350_20261217T123424_P05036_N_F_J_001",
        "time": "2026-12-17T12:33:50.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_062_D_078_4005_DHDH_A_20261215T121851_20261215T121926_P05036_N_F_J_001",
        "time": "2026-12-15T12:18:51.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_062_D_077_4005_DHDH_A_20261215T121818_20261215T121852_P05036_N_F_J_001",
        "time": "2026-12-15T12:18:18.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_062_D_076_4005_DHDH_A_20261215T121744_20261215T121819_P05036_N_F_J_001",
        "time": "2026-12-15T12:17:44.000Z"
       }
      ]
     },
     "GUNW": {
      "hits": 73,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_091_D_076_038_2000_SH_20261205T123423_20261205T123457_20261217T123423_20261217T123458_P05036_N_F_J_001",
        "time": "2026-12-05T12:34:23.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_091_D_075_038_2000_SH_20261205T123349_20261205T123424_20261217T123350_20261217T123424_P05036_N_F_J_001",
        "time": "2026-12-05T12:33:49.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_062_D_078_038_2000_SH_20261203T121851_20261203T121925_20261215T121851_20261215T121926_P05036_N_F_J_001",
        "time": "2026-12-03T12:18:51.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_062_D_077_038_2000_SH_20261203T121817_20261203T121852_20261215T121818_20261215T121852_P05036_N_F_J_001",
        "time": "2026-12-03T12:18:17.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_062_D_076_038_2000_SH_20261203T121744_20261203T121818_20261215T121744_20261215T121819_P05036_N_F_J_001",
        "time": "2026-12-03T12:17:44.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_040_A_015_038_4000_SH_20261201T230528_20261201T230603_20261213T230529_20261213T230604_P05036_N_F_J_001",
        "time": "2026-12-01T23:05:28.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_040_A_014_038_4000_SH_20261201T230455_20261201T230529_20261213T230455_20261213T230530_P05036_N_F_J_001",
        "time": "2026-12-01T23:04:55.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_040_A_013_038_4000_SH_20261201T230421_20261201T230456_20261213T230422_20261213T230456_P05036_N_F_J_001",
        "time": "2026-12-01T23:04:21.000Z"
       }
      ]
     }
    }
   },
   "ARUNACHAL_EAST": {
    "desc": "Arunachal Pradesh eastern sector",
    "bbox": "94.2,26.9,97.0,29.2",
    "collections": {
     "GCOV": {
      "hits": 62,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_134_D_075_2005_QPDH_A_20261220T120851_20261220T120914_P05036_N_P_J_001",
        "time": "2026-12-20T12:08:51.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_134_D_075_2005_DHDH_M_20261220T120851_20261220T120926_P05036_N_F_J_001",
        "time": "2026-12-20T12:08:51.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_112_A_016_4005_DHDH_A_20261218T225743_20261218T225818_P05036_N_F_J_001",
        "time": "2026-12-18T22:57:43.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_112_A_015_4005_DHDH_A_20261218T225710_20261218T225744_P05036_N_F_J_001",
        "time": "2026-12-18T22:57:10.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_062_D_075_4005_DHDH_A_20261215T121711_20261215T121745_P05036_N_F_J_001",
        "time": "2026-12-15T12:17:11.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_062_D_074_4005_DHDH_A_20261215T121637_20261215T121712_P05036_N_F_J_001",
        "time": "2026-12-15T12:16:37.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_040_A_016_4005_DHDH_A_20261213T230603_20261213T230637_P05036_N_F_J_001",
        "time": "2026-12-13T23:06:03.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_040_A_015_4005_DHDH_A_20261213T230529_20261213T230604_P05036_N_F_J_001",
        "time": "2026-12-13T23:05:29.000Z"
       }
      ]
     },
     "GUNW": {
      "hits": 60,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_062_D_075_038_2000_SH_20261203T121710_20261203T121745_20261215T121711_20261215T121745_P05036_N_F_J_001",
        "time": "2026-12-03T12:17:10.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_062_D_074_038_2000_SH_20261203T121637_20261203T121711_20261215T121637_20261215T121712_P05036_N_F_J_001",
        "time": "2026-12-03T12:16:37.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_040_A_016_038_4000_SH_20261201T230602_20261201T230637_20261213T230603_20261213T230637_P05036_N_F_J_001",
        "time": "2026-12-01T23:06:02.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_040_A_015_038_4000_SH_20261201T230528_20261201T230603_20261213T230529_20261213T230604_P05036_N_F_J_001",
        "time": "2026-12-01T23:05:28.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_011_A_016_038_4000_SH_20261129T224923_20261129T224958_20261211T224924_20261211T224958_P05036_N_F_J_001",
        "time": "2026-11-29T22:49:23.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_011_A_015_038_4000_SH_20261129T224850_20261129T224924_20261211T224850_20261211T224925_P05036_N_F_J_001",
        "time": "2026-11-29T22:48:50.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_163_D_075_037_2000_SH_20261128T122529_20261128T122604_20261210T122530_20261210T122604_P05036_N_F_J_001",
        "time": "2026-11-28T12:25:29.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_163_D_074_037_2000_SH_20261128T122455_20261128T122530_20261210T122456_20261210T122531_P05036_N_F_J_001",
        "time": "2026-11-28T12:24:55.000Z"
       }
      ]
     }
    }
   },
   "LADAKH_NORTH": {
    "desc": "Ladakh high-altitude sector",
    "bbox": "75.8,32.6,80.3,35.4",
    "collections": {
     "GCOV": {
      "hits": 124,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_072_2005_QPDH_A_20261220T134703_20261220T134734_P05036_N_F_J_001",
        "time": "2026-12-20T13:47:03.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_071_2005_QPDH_A_20261220T134630_20261220T134704_P05036_N_F_J_001",
        "time": "2026-12-20T13:46:30.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_070_2005_QPDH_A_20261220T134615_20261220T134631_P05036_N_P_J_001",
        "time": "2026-12-20T13:46:15.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_070_2005_DHDH_M_20261220T134556_20261220T134631_P05036_N_F_J_001",
        "time": "2026-12-20T13:45:56.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_127_A_020_4005_DHDH_A_20261219T235814_20261219T235823_P05036_N_P_J_001",
        "time": "2026-12-19T23:58:14.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_127_A_020_2005_DHDH_M_20261219T235814_20261219T235849_P05036_N_F_J_001",
        "time": "2026-12-19T23:58:14.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_127_A_019_4005_DHDH_A_20261219T235740_20261219T235815_P05036_N_F_J_001",
        "time": "2026-12-19T23:57:40.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_127_A_018_4005_DHDH_A_20261219T235706_20261219T235741_P05036_N_F_J_001",
        "time": "2026-12-19T23:57:06.000Z"
       }
      ]
     },
     "GUNW": {
      "hits": 105,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_055_A_019_038_4000_SH_20261203T000559_20261203T000634_20261215T000600_20261215T000634_P05036_N_F_J_001",
        "time": "2026-12-03T00:05:59.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_055_A_018_038_4000_SH_20261203T000525_20261203T000600_20261215T000526_20261215T000601_P05036_N_F_J_001",
        "time": "2026-12-03T00:05:25.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_034_D_072_038_2000_SH_20261201T133843_20261201T133918_20261213T133844_20261213T133919_P05036_N_F_J_001",
        "time": "2026-12-01T13:38:43.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_034_D_071_038_2000_SH_20261201T133810_20261201T133844_20261213T133810_20261213T133845_P05036_N_F_J_001",
        "time": "2026-12-01T13:38:10.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_034_D_070_038_2000_SH_20261201T133736_20261201T133811_20261213T133736_20261213T133811_P05036_N_F_J_001",
        "time": "2026-12-01T13:37:36.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_026_A_020_038_4000_SH_20261130T234954_20261130T235010_20261212T234955_20261212T235011_P05036_N_P_J_001",
        "time": "2026-11-30T23:49:54.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_026_A_020_038_2000_SH_20261130T234954_20261130T235029_20261212T234955_20261212T235029_P05036_N_F_J_001",
        "time": "2026-11-30T23:49:54.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_026_A_019_038_4000_SH_20261130T234920_20261130T234955_20261212T234921_20261212T234956_P05036_N_F_J_001",
        "time": "2026-11-30T23:49:20.000Z"
       }
      ]
     }
    }
   },
   "THAR_WEST": {
    "desc": "Thar desert / Rajasthan western sector",
    "bbox": "68.2,24.2,71.8,29.5",
    "collections": {
     "GCOV": {
      "hits": 126,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_142_A_015_4005_DHDH_A_20261221T005342_20261221T005416_P05036_N_F_J_001",
        "time": "2026-12-21T00:53:42.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_142_A_014_4005_DHDH_A_20261221T005308_20261221T005343_P05036_N_F_J_001",
        "time": "2026-12-21T00:53:08.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_076_2005_QPDH_A_20261220T134918_20261220T134954_P05036_N_F_J_001",
        "time": "2026-12-20T13:49:18.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_075_2005_QPDH_A_20261220T134844_20261220T134919_P05036_N_F_J_001",
        "time": "2026-12-20T13:48:44.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_017_4005_DHDH_A_20261219T003810_20261219T003845_P05036_N_F_J_001",
        "time": "2026-12-19T00:38:10.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_016_4005_DHDH_A_20261219T003736_20261219T003811_P05036_N_F_J_001",
        "time": "2026-12-19T00:37:36.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_015_4005_DHDH_A_20261219T003703_20261219T003737_P05036_N_F_J_001",
        "time": "2026-12-19T00:37:03.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_014_4005_DHDH_A_20261219T003629_20261219T003704_P05036_N_F_J_001",
        "time": "2026-12-19T00:36:29.000Z"
       }
      ]
     },
     "GUNW": {
      "hits": 117,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_092_D_075_038_2000_SH_20261205T141342_20261205T141417_20261217T141343_20261217T141417_P05036_N_F_J_001",
        "time": "2026-12-05T14:13:42.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_092_D_074_038_2000_SH_20261205T141309_20261205T141343_20261217T141309_20261217T141344_P05036_N_F_J_001",
        "time": "2026-12-05T14:13:09.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_092_D_073_038_2000_SH_20261205T141235_20261205T141310_20261217T141235_20261217T141310_P05036_N_F_J_001",
        "time": "2026-12-05T14:12:35.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_063_D_076_038_2000_SH_20261203T135737_20261203T135811_20261215T135737_20261215T135812_P05036_N_F_J_001",
        "time": "2026-12-03T13:57:37.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_063_D_075_038_2000_SH_20261203T135703_20261203T135738_20261215T135704_20261215T135738_P05036_N_F_J_001",
        "time": "2026-12-03T13:57:03.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_063_D_074_038_2000_SH_20261203T135630_20261203T135704_20261215T135630_20261215T135705_P05036_N_F_J_001",
        "time": "2026-12-03T13:56:30.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_041_A_016_038_4000_SH_20261202T004555_20261202T004630_20261214T004556_20261214T004630_P05036_N_F_J_001",
        "time": "2026-12-02T00:45:55.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_041_A_015_038_4000_SH_20261202T004522_20261202T004556_20261214T004522_20261214T004557_P05036_N_F_J_001",
        "time": "2026-12-02T00:45:22.000Z"
       }
      ]
     }
    }
   },
   "RANN_WEST": {
    "desc": "Rann of Kachchh western sector",
    "bbox": "68.4,22.9,71.2,24.6",
    "collections": {
     "GCOV": {
      "hits": 67,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_142_A_014_4005_DHDH_A_20261221T005308_20261221T005343_P05036_N_F_J_001",
        "time": "2026-12-21T00:53:08.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_142_A_013_4005_DHDH_A_20261221T005233_20261221T005309_P05036_N_F_J_001",
        "time": "2026-12-21T00:52:33.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_077_2005_QPDH_A_20261220T134957_20261220T135026_P05036_N_F_J_001",
        "time": "2026-12-20T13:49:57.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_135_D_076_2005_QPDH_A_20261220T134918_20261220T134954_P05036_N_F_J_001",
        "time": "2026-12-20T13:49:18.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_014_4005_DHDH_A_20261219T003629_20261219T003704_P05036_N_F_J_001",
        "time": "2026-12-19T00:36:29.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_113_A_013_4005_DHDH_A_20261219T003556_20261219T003630_P05036_N_F_J_001",
        "time": "2026-12-19T00:35:56.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_063_D_077_4005_DHDH_A_20261215T135811_20261215T135846_P05036_N_F_J_001",
        "time": "2026-12-15T13:58:11.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GCOV_038_063_D_076_4005_DHDH_A_20261215T135801_20261215T135812_P05036_N_P_J_001",
        "time": "2026-12-15T13:58:01.000Z"
       }
      ]
     },
     "GUNW": {
      "hits": 62,
      "top": [
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_063_D_077_038_2000_SH_20261203T135810_20261203T135845_20261215T135811_20261215T135846_P05036_N_F_J_001",
        "time": "2026-12-03T13:58:10.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_063_D_076_038_2000_SH_20261203T135737_20261203T135811_20261215T135737_20261215T135812_P05036_N_F_J_001",
        "time": "2026-12-03T13:57:37.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_041_A_014_038_4000_SH_20261202T004448_20261202T004523_20261214T004449_20261214T004523_P05036_N_F_J_001",
        "time": "2026-12-02T00:44:48.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_037_041_A_013_038_4000_SH_20261202T004414_20261202T004449_20261214T004415_20261214T004450_P05036_N_F_J_001",
        "time": "2026-12-02T00:44:14.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_164_D_076_037_2000_SH_20261128T140556_20261128T140630_20261210T140553_20261210T140631_P05036_N_F_J_001",
        "time": "2026-11-28T14:05:56.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_142_A_014_037_4000_SH_20261127T005307_20261127T005341_20261209T005307_20261209T005342_P05036_N_F_J_001",
        "time": "2026-11-27T00:53:07.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_142_A_013_037_4000_SH_20261127T005232_20261127T005308_20261209T005233_20261209T005308_P05036_N_F_J_001",
        "time": "2026-11-27T00:52:32.000Z"
       },
       {
        "granuleId": "NISAR_L2_PR_GUNW_036_135_D_077_037_2000_SH_20261126T134954_20261126T135025_20261208T134957_20261208T135026_P05036_N_F_J_001",
        "time": "2026-11-26T13:49:54.000Z"
       }
      ]
     }
    }
   }
  }
 },
 "generatedUtc": "2026-12-23T16:41:50.053671+00:00",
 "engineGitSha": "dev",
 "honesty": {
  "items": [
   "Every number comes from real NISAR HDF5 pixels or the live CMR catalog \u2014 zero synthetic values.",
   "Bhoonidhi S-band is DNS-geo-gated from non-India egress and reported as unreachable \u2014 never faked.",
   "Pending single-pair candidates are never promoted; Gate-3 dual-period persistence is required.",
   "Out-of-country confounder cases are labeled RIVERINE_CONFOUNDER_LIBRARY and never presented as border findings.",
   "NISAR L1/L2 latency is 36-72h on a 12-day repeat \u2014 this is STRATEGIC PATTERN-OF-LIFE / EOB, not live tracking."
  ]
 }
};
