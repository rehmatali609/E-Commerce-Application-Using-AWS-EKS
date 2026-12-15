{{/*
Common helpers for the robot-shop chart.
*/}}

{{/* Labels put on every object */}}
{{- define "robot-shop.labels" -}}
app.kubernetes.io/part-of: robot-shop
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/instance: {{ .Release.Name }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* Full image reference for one of the shop's own images, e.g. robot-shop/rs-cart:local */}}
{{- define "robot-shop.image" -}}
{{- $root := index . 0 -}}
{{- $name := index . 1 -}}
{{- if not $root.Values.image.registry -}}
{{- fail "image.registry is empty: pass --set image.registry=<registry>" -}}
{{- end -}}
{{- if not $root.Values.image.tag -}}
{{- fail "image.tag is empty: pass --set image.tag=<tag>" -}}
{{- end -}}
{{- printf "%s/%s%s:%s" $root.Values.image.registry $root.Values.image.prefix $name $root.Values.image.tag -}}
{{- end -}}

{{/* Name of the Secret that holds all passwords */}}
{{- define "robot-shop.secretName" -}}
{{- default "robot-shop-credentials" .Values.secrets.existingSecret -}}
{{- end -}}

{{/* Pod-level settings shared by every workload */}}
{{- define "robot-shop.podCommon" -}}
serviceAccountName: {{ .Values.serviceAccount.name }}
automountServiceAccountToken: false
{{- end -}}

{{/* storageClassName line for a PVC, omitted when empty (cluster default) */}}
{{- define "robot-shop.storageClass" -}}
{{- with .Values.persistence.storageClassName }}
storageClassName: {{ . }}
{{- end }}
{{- end -}}
