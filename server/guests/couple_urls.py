"""The couple's pages, under /admin/ (see guests/dashboard.py)."""
from django.urls import path

from . import dashboard, tables, thanks

app_name = 'couple'
urlpatterns = [
    path('', dashboard.overview, name='overview'),
    path('garden.json', dashboard.garden_now, name='garden'),
    path('guests/', dashboard.guest_list, name='guests'),
    path('guests/new/', dashboard.guest_new, name='guest_new'),
    path('guests/chosen/', dashboard.guest_bulk, name='guest_bulk'),
    path('guests/<int:pk>/', dashboard.guest_page, name='guest'),
    path('guests/<int:pk>/remove/', dashboard.guest_delete, name='guest_delete'),
    path('guests/<int:pk>/whatsapp/', dashboard.send, name='send'),
    path('guests/<int:pk>/fix/', dashboard.guest_fix, name='guest_fix'),
    path('tables/', tables.page, name='tables'),
    path('tables/send/', tables.page, {'view': 'send'}, name='tables_send'),
    path('tables/hall/', tables.page, {'view': 'hall'}, name='tables_hall'),
    path('tables.json', tables.now, name='tables_now'),
    path('tables/save/', tables.save, name='tables_save'),
    path('tables/settings/', tables.plan_settings, name='tables_settings'),
    path('tables/floor/', tables.floor, name='tables_floor'),
    path('tables/notes/<int:pk>/read/', tables.note, name='tables_note'),
    path('tables/message/<int:pk>/', tables.message, name='tables_message'),
    path('tables/hotel/', tables.hotel, name='tables_hotel'),
    path('tables/hotel.xlsx', tables.hotel_sheet, name='tables_hotel_sheet'),
    path('tables/board/', tables.board, name='tables_board'),
    path('thank-you/', thanks.page, name='thanks'),
    path('thank-you/<int:pk>/send/', thanks.send, name='thanks_send'),
    path('thank-you/<int:pk>/mark/', thanks.mark, name='thanks_mark'),
    path('help/', dashboard.help_page, name='help'),
    path('where-replies-go/', dashboard.reply_numbers, name='numbers'),
    path('add-from-excel/', dashboard.import_sheet, name='import'),
    path('add-from-excel/guest-list.xlsx', dashboard.blank_sheet, name='blank'),
    path('guests.xlsx', dashboard.export_sheet, name='export'),
]
